using DeviceLedger;
using System.Text.Json;

const string InventoryHeader = "deviceId,ownerId\n";
const string TicketsHeader = "ticketId,deviceId,ownerId\n";
static Report Compare(string inventory, string tickets) =>
    Reconciliation.Compare(new Snapshot(InventoryHeader + inventory, TicketsHeader + tickets));

static string FileText(string source) =>
    File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "samples", source + ".csv"));

static void Equal<T>(T expected, T actual)
{
    if (!EqualityComparer<T>.Default.Equals(expected, actual))
        throw new Exception($"Expected {expected}, got {actual}");
}

static void Reject(Snapshot data, string fragment)
{
    try { Reconciliation.Compare(data); }
    catch (ExportException ex) when (ex.Message.Contains(fragment, StringComparison.Ordinal)) { return; }
    throw new Exception($"Expected error containing '{fragment}'");
}

var checks = new (string Name, Action Run)[]
{
    ("published fixtures and ordered classifications", () =>
    {
        var r = Reconciliation.Compare(new(FileText("inventory"), FileText("tickets")));
        Equal((6, 2, 4), (r.TotalDevices, r.Matched, r.Flagged));
        Equal("matched,ownerMismatch,duplicate,missingTicket,matched,missingInventory",
            string.Join(',', r.Devices.Select(d => d.Status)));
    }),
    ("correcting an owner resolves exactly one device", () =>
    {
        var r = Reconciliation.Compare(new(FileText("inventory"), FileText("tickets").Replace("USR-09", "USR-02")));
        Equal((6, 3, 3), (r.TotalDevices, r.Matched, r.Flagged));
    }),
    ("empty exports with headers", () => Equal(0, Compare("", "").TotalDevices)),
    ("ticket only", () => Equal("missingInventory", Compare("", "T,D,X").Devices.Single().Status)),
    ("inventory only", () => Equal("missingTicket", Compare("D,X", "").Devices.Single().Status)),
    ("duplicate beats mismatch and retains all evidence", () =>
    {
        var d = Compare("D,X\nd,Y", "T,D,Z").Devices.Single();
        Equal(("duplicate", 2, 1), (d.Status, d.Inventory.Length, d.Tickets.Length));
    }),
    ("duplicate beats absent source", () =>
        Equal("duplicate", Compare("", "T,D,X\nT,D,X").Devices.Single().Status)),
    ("two tickets for same device", () =>
        Equal("duplicate", Compare("D,X", "T,D,X\nU,D,X").Devices.Single().Status)),
    ("same ticket for two devices fails closed", () =>
        Reject(new(InventoryHeader, TicketsHeader + "T,D,X\nt,B,Y"), "Tickets line 3")),
    ("normalize BOM, quotes, case and whitespace, retain physical line numbers", () =>
    {
        var r = Reconciliation.Compare(new("\uFEFF\"DeviceId\",ownerID\r\n\r\n \"D_11\", \"x\"  ",
            TicketsHeader + " t-1 ,d_11,X"));
        var d = r.Devices.Single();
        Equal(("D_11", "matched", 3, "T-1"), (d.DeviceId, d.Status, d.Inventory[0].Line, d.Tickets[0].TicketId));
    }),
    ("leading zeros matter", () => Equal(2, Compare("01,X", "T,1,Y").Flagged)),
    ("wrong header order", () => Reject(new("ownerId,deviceId", TicketsHeader), "expected deviceId,ownerId")),
    ("missing field", () => Reject(new(InventoryHeader + "D", TicketsHeader), "expected 2 fields")),
    ("surplus field", () => Reject(new(InventoryHeader, TicketsHeader + "T,D,X,Z"), "expected 3 fields")),
    ("blank identifier", () => Reject(new(InventoryHeader + "D, ", TicketsHeader), "invalid ownerId")),
    ("no null uploads", () => Reject(new(null, TicketsHeader), "Inventory is empty")),
    ("reject unterminated quotes", () => Reject(new(InventoryHeader + "\"D,X", TicketsHeader), "invalid deviceId")),
    ("reject formula prefix", () => Reject(new(InventoryHeader + "D,=X", TicketsHeader), "invalid ownerId")),
    ("long identifier", () => Reject(new(InventoryHeader + new string('D', 41) + ",X", TicketsHeader), "invalid deviceId")),
    ("at and over row cap", () =>
    {
        var input = string.Concat(Enumerable.Range(0, 2000).Select(i => $"D{i},X\n"));
        Equal(2000, Compare(input, "").Flagged);
        Reject(new(InventoryHeader + input + "D,X", TicketsHeader), "maximum 2000");
    }),
    ("replaying a snapshot is deterministic", () =>
    {
        var a = Compare("Z,X\nA,X", "T,Z,X");
        var b = Compare("Z,X\nA,X", "T,Z,X");
        Equal("A", a.Devices[0].DeviceId);
        Equal(JsonSerializer.Serialize(a), JsonSerializer.Serialize(b));
    }),
    ("generated snapshots preserve every row and classify each key once", () =>
    {
        var random = new Random(123);
        for (var i = 0; i < 100; i++)
        {
            var inventory = Enumerable.Range(0, random.Next(50)).Select(_ => $"D{random.Next(15)},X").ToArray();
            var tickets = Enumerable.Range(0, random.Next(50)).Select(j => $"T{j},D{random.Next(15)},Y").ToArray();
            var report = Compare(string.Join('\n', inventory), string.Join('\n', tickets));
            Equal(inventory.Length, report.Devices.Sum(d => d.Inventory.Length));
            Equal(tickets.Length, report.Devices.Sum(d => d.Tickets.Length));
            Equal(report.TotalDevices, report.Devices.Select(d => d.DeviceId).Distinct().Count());
            Equal(report.TotalDevices, report.Matched + report.Flagged);
        }
    })
};

var failures = 0;
foreach (var (name, run) in checks)
{
    try { run(); Console.WriteLine($"PASS  {name}"); }
    catch (Exception ex) { failures++; Console.Error.WriteLine($"FAIL  {name}\n{ex}"); }
}
Console.WriteLine($"{checks.Length - failures}/{checks.Length} checks passed");
return failures == 0 ? 0 : 1;
