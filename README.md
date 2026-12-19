# DeviceLedger

[Try the live demo](https://ethan-zhao.zixizhao-dev.chatgpt.site/deviceledger/index.html) · [View portfolio](https://ethan-zhao.zixizhao-dev.chatgpt.site/#projects)

DeviceLedger compares a device inventory with a snapshot of open support tickets. It flags missing devices, duplicate assignments and owner mismatches, then shows the original CSV rows behind each finding. Reviewers can export the results for follow-up.

This AI-assisted portfolio project uses synthetic records. The live demo runs in your browser using JavaScript. The local version uses a C# API built with ASP.NET Core on .NET 10.

## Try it in one minute

Open the [live demo](https://ethan-zhao.zixizhao-dev.chatgpt.site/deviceledger/index.html) or open `src/DeviceLedger.Web/wwwroot/index.html` in a local copy of the repository.

1. The sample opens with **6 devices, 2 matches, and 4 flags**. Choose **Flagged**.
2. Expand **DEV-103**. Two inventory rows disagree. Selecting the first row would hide the conflict with the second row.
3. In **Current tickets**, change the owner on **T-202** from `USR-09` to `USR-02`. Click **Compare snapshots**. The queue now has three flags.
4. Choose **Export results** to download all devices, including matches. Open the file as text to preserve leading zeros in IDs.
5. Remove the owner from one row and rerun. The error identifies the source and line. Use **Reset sample** to restore the original data.

Use only synthetic IDs. Inputs live in the page until edited or reset. A downloaded CSV will remain on disk.

## Run the ASP.NET Core version

Use the .NET 10 SDK. Run commands from the folder containing `DeviceLedger.slnx`. No external NuGet packages, npm packages, database, or credentials are needed.

```sh
dotnet build -c Release
dotnet run -c Release --project src/DeviceLedger.Web
```

Open [http://127.0.0.1:5186/](http://127.0.0.1:5186/). **Local ASP.NET Core API** in the header confirms the page sends JSON to the C# endpoint. Use Ctrl+C in the terminal to stop it.

The API listens on the loopback interface for local review.

## Verify the behavior

Run the C# checks in a second terminal. They reference the web project directly and exit with a nonzero status on any failure.

```sh
dotnet run -c Release --project tests/DeviceLedger.Checks
```

Node.js is optional. With Node.js 22 or 24, choose one of the following commands.

| Scope | Command |
| --- | --- |
| 25 checks for the standalone engine and fixtures | `node --test tests/compare.test.cjs` |
| Same checks plus two API comparison groups, with the server running | `node tests/compare.test.cjs --api` |

The 22 C# checks and the JavaScript suite cover duplicate precedence, inconsistent ticket IDs, line numbers, header-only exports, quoted IDs, invalid input, row limits, and deterministic output. Each suite also generates 100 reproducible snapshots to check that no source rows disappear. The API comparison groups verify response equivalence on valid fixtures and meaningful HTTP 400 errors on invalid inputs.

## Input contract

One inventory row and one **current** assignment ticket are expected per device. A ticket history must be reduced to a current snapshot upstream. Two different devices cannot share a ticket ID.

| Export | Required columns, in order | Example |
| --- | --- | --- |
| [Inventory](src/DeviceLedger.Web/wwwroot/samples/inventory.csv) | `deviceId,ownerId` | `DEV-102,USR-02` |
| [Tickets](src/DeviceLedger.Web/wwwroot/samples/tickets.csv) | `ticketId,deviceId,ownerId` | `T-202,DEV-102,USR-09` |

The parser accepts an intentionally small CSV dialect. IDs contain 1–40 ASCII letters, digits, hyphens, or underscores and start with a letter or digit. Paired double quotes around a single ID are allowed. Embedded commas, escaped quotes, and multiline values are outside the format. Whitespace is trimmed and identifiers are uppercased. Leading zeros survive. Blank lines are skipped but still count toward physical line numbers. Header-only files represent empty snapshots.

Each export supports up to 2,000 data rows. The JSON request body is limited to 1 MiB.

## How decisions work

The reader validates both exports before returning a report. A malformed row invalidates the whole request because dropping one bad row could create a false missing-device finding. The comparison groups both sources by normalized device ID, takes the union of keys, and returns one primary result per device in ordinal ID order.

| Priority | Condition | Result | Sample |
| --- | --- | --- | --- |
| 1 | Multiple rows on either side | `duplicate` | DEV-103 |
| 2 | Only a ticket exists | `missingInventory` | DEV-106 |
| 3 | Only an inventory row exists | `missingTicket` | DEV-104 |
| 4 | Unique rows with different owners | `ownerMismatch` | DEV-102 |
| 5 | Unique rows with the same owner | `matched` | DEV-101, DEV-105 |

The comparison preserves every normalized source row with its original line number. It never chooses a winner among duplicates. One primary result keeps the count of devices accurate. Clearing a duplicate may reveal a secondary discrepancy on the next run.

### HTTP example

Send `POST /api/reconcile` with `Content-Type: application/json`.

```json
{
  "inventoryCsv": "deviceId,ownerId\nDEV-102,USR-02",
  "ticketsCsv": "ticketId,deviceId,ownerId\nT-202,DEV-102,USR-09"
}
```

Expected HTTP 200 response

```json
{
  "totalDevices": 1,
  "matched": 0,
  "flagged": 1,
  "devices": [
    {
      "deviceId": "DEV-102",
      "status": "ownerMismatch",
      "inventory": [
        { "line": 2, "deviceId": "DEV-102", "ownerId": "USR-02", "ticketId": null }
      ],
      "tickets": [
        { "line": 2, "deviceId": "DEV-102", "ownerId": "USR-09", "ticketId": "T-202" }
      ]
    }
  ]
}
```

A malformed CSV receives HTTP 400 with an `error` field. For example, a missing inventory owner column produces `Inventory line 2: expected 2 fields.`

## Engineering notes

- [ExportReader.cs](src/DeviceLedger.Web/ExportReader.cs) handles validation, normalization, and line tracking. [Reconciliation.cs](src/DeviceLedger.Web/Reconciliation.cs) has no HTTP or storage dependencies. [Program.cs](src/DeviceLedger.Web/Program.cs) binds the API and serves the UI.
- Grouping takes expected linear time in the number of rows. Sorting the distinct device IDs adds O(k log k) time for k devices. Keeping both snapshots in memory costs O(n) space and makes evidence easy to inspect at this scale.
- [compare.js](src/DeviceLedger.Web/wwwroot/compare.js) implements the same rules for offline review. [app.js](src/DeviceLedger.Web/wwwroot/app.js) selects the API on localhost or 127.0.0.1 at port 5186. It uses the browser engine elsewhere. Two implementations can drift, which is why the optional API tests compare full reports.
- A real deployment would need access controls, retention rules, and a clear definition of the authoritative owner source. This prototype has no authentication or persistent state.

## Future work

A future comparison between two reports could distinguish a resolved assignment from a device that disappeared from both sources. For example, DEV-102 moving from `ownerMismatch` to `matched` would count as resolved. A missing device would still need review.
