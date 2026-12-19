namespace DeviceLedger;

public sealed record Snapshot(string? InventoryCsv, string? TicketsCsv);
public sealed record SourceRow(int Line, string DeviceId, string OwnerId, string? TicketId);
public sealed record DeviceComparison(
    string DeviceId, string Status, SourceRow[] Inventory, SourceRow[] Tickets);
public sealed record Report(
    int TotalDevices, int Matched, int Flagged, DeviceComparison[] Devices);

public static class Reconciliation
{
    public static Report Compare(Snapshot input)
    {
        var inventory = ExportReader.Inventory(input.InventoryCsv).ToLookup(row => row.DeviceId);
        var tickets = ExportReader.Tickets(input.TicketsCsv).ToLookup(row => row.DeviceId);
        var keys = inventory.Select(g => g.Key).Union(tickets.Select(g => g.Key));
        var devices = keys.Order(StringComparer.Ordinal).Select(id =>
        {
            var left = inventory[id].ToArray();
            var right = tickets[id].ToArray();
            return new DeviceComparison(id, Classify(left, right), left, right);
        }).ToArray();

        var matched = devices.Count(d => d.Status == "matched");
        return new Report(devices.Length, matched, devices.Length - matched, devices);
    }

    // One action per device. Preserve both sets of evidence even when the key is ambiguous.
    private static string Classify(SourceRow[] inventory, SourceRow[] tickets)
    {
        if (inventory.Length > 1 || tickets.Length > 1) return "duplicate";
        if (inventory.Length == 0) return "missingInventory";
        if (tickets.Length == 0) return "missingTicket";
        return inventory[0].OwnerId == tickets[0].OwnerId ? "matched" : "ownerMismatch";
    }
}
