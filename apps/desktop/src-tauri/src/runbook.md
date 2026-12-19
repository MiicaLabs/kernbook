# Local runbook

A runbook keeps the steps of a task next to the commands that run them. This one is a plain Markdown file: edit it, run it, commit it.

## 1. Check the data

SQL runs in a DuckDB database in memory, so a query needs no server.

```sql
SELECT service, status, latency_ms
FROM (VALUES ('api', 200, 12), ('db', 200, 4), ('cache', 503, 0)) AS checks(service, status, latency_ms)
ORDER BY latency_ms DESC;
```

## 2. Serve this folder

This cell is pinned as a background task: start it from the Pinned bar at the top and it runs in its own process. Stopping it, closing the notebook or quitting kernbook stops the server too.

```python pinned background
import http.server

print("Serving on http://127.0.0.1:8080", flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", 8080), http.server.SimpleHTTPRequestHandler).serve_forever()
```
