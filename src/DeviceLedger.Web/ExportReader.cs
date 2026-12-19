namespace DeviceLedger;

public sealed class ExportException(string message) : Exception(message);

public static class ExportReader
{
    private const int MaxRows = 2_000;

    // A deliberately narrow CSV dialect. Every column is a short token, never free text.
    private static bool IsIdentifier(string value) =>
        value.Length is >= 1 and <= 40 &&
        char.IsAsciiLetterOrDigit(value[0]) &&
        value.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_');

    public static IEnumerable<SourceRow> Inventory(string? csv) =>
        Read(csv, "Inventory", ["deviceId", "ownerId"]);

    public static IEnumerable<SourceRow> Tickets(string? csv)
    {
        var devicesByTicket = new Dictionary<string, string>();
        foreach (var row in Read(csv, "Tickets", ["ticketId", "deviceId", "ownerId"]))
        {
            var ticketId = row.TicketId!;
            if (devicesByTicket.TryGetValue(ticketId, out var device) && device != row.DeviceId)
                throw new ExportException($"Tickets line {row.Line}: a ticket ID refers to two devices.");
            devicesByTicket[ticketId] = row.DeviceId;
            yield return row;
        }
    }

    private static IEnumerable<SourceRow> Read(string? csv, string source, string[] columns)
    {
        if (string.IsNullOrWhiteSpace(csv))
            throw new ExportException($"{source} is empty. Provide a header even for an empty snapshot.");

        using var reader = new StringReader(csv.TrimStart('\uFEFF'));
        var lineNumber = 0;
        var records = 0;
        var headerSeen = false;
        while (reader.ReadLine() is { } raw)
        {
            lineNumber++;
            if (string.IsNullOrWhiteSpace(raw)) continue;
            var location = $"{source} line {lineNumber}";
            // The extra split catches surplus fields without allocating an unbounded array.
            var fields = raw.Split(',', columns.Length + 1, StringSplitOptions.TrimEntries);
            if (fields.Length != columns.Length)
                throw new ExportException($"{location}: expected {columns.Length} fields.");

            for (var i = 0; i < fields.Length; i++)
            {
                var value = fields[i];
                if (value.Length >= 2 && value[0] == '"' && value[^1] == '"')
                    value = value[1..^1].Trim();
                if (headerSeen && !IsIdentifier(value))
                    throw new ExportException($"{location}: invalid {columns[i]}. Use 1–40 ASCII letters, digits, hyphens or underscores, starting with a letter or digit.");
                fields[i] = value.ToUpperInvariant();
            }

            if (!headerSeen)
            {
                if (!fields.SequenceEqual(columns, StringComparer.OrdinalIgnoreCase))
                    throw new ExportException($"{location}: expected {string.Join(',', columns)}.");
                headerSeen = true;
                continue;
            }

            if (++records > MaxRows)
                throw new ExportException($"{source}: maximum {MaxRows} data rows.");
            yield return new SourceRow(lineNumber, fields[^2], fields[^1],
                fields.Length == 3 ? fields[0] : null);
        }

        if (!headerSeen) throw new ExportException($"{source}: missing header.");
    }
}
