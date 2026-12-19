using DeviceLedger;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://127.0.0.1:5186");
builder.WebHost.ConfigureKestrel(server => server.Limits.MaxRequestBodySize = 1_048_576);
builder.Configuration["AllowedHosts"] = "127.0.0.1;localhost";

var app = builder.Build();
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers.ContentSecurityPolicy =
        "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'";
    ctx.Response.Headers.XContentTypeOptions = "nosniff";
    ctx.Response.Headers.CacheControl = "no-store";
    await next();
});
app.UseDefaultFiles();
app.UseStaticFiles();

app.MapPost("/api/reconcile", (Snapshot snapshot) =>
{
    try
    {
        return Results.Ok(Reconciliation.Compare(snapshot));
    }
    catch (ExportException ex)
    {
        return Results.BadRequest(new { error = ex.Message });
    }
});

app.Run();
