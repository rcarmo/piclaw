# Native charts and tables in Classic

Use `send_a2ui` with raw `messages` and a plain `fallback`. The current renderer must offer both A2UI v1.0 Basic and `urn:piclaw:a2ui:dataviews:1` on the accepted turn. If it does not, give a plain-text summary or use the existing dashboard widget path. The data catalogue is a Piclaw extension, not part of the Basic Catalogue; these two types are not Express functions.

```json
{
  "fallback": "Runs increased from 4 in January to 9 in March; February is missing.",
  "messages": [{
    "version": "1.0",
    "createSurface": {
      "surfaceId": "draft",
      "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
      "components": [
        { "id": "root", "component": "Column", "children": ["plot", "totals"] },
        { "id": "plot", "component": "Chart", "@catalogId": "urn:piclaw:a2ui:dataviews:1", "label": "Monthly runs", "data": {"@path": "/chart"} },
        { "id": "totals", "component": "Table", "@catalogId": "urn:piclaw:a2ui:dataviews:1", "label": "Latest totals", "data": {"@path": "/table"} }
      ],
      "dataModel": {
        "chart": {
          "kind": "area",
          "xLabel": "Month",
          "yLabel": "Runs",
          "labels": ["Jan", "Feb", "Mar"],
          "series": [{ "name": "Runs", "values": [4, null, 9] }]
        },
        "table": {
          "columns": [{ "id": "service", "label": "Service", "type": "text" }, { "id": "runs", "label": "Runs", "type": "number" }],
          "order": ["worker_a"],
          "rows": { "worker_a": { "service": "Worker A", "runs": 9 } }
        }
      }
    }
  }]
}
```

- `Chart`: `line`, `bar`, or `area`; up to six named series and 96 categorical labels. Every series has one value per label; use `null` for missing data. Optional `legend`, `xLabel`, `yLabel`, and `stacked` (area/bar only). Classic provides tooltips and a readable data table. No arbitrary ECharts config, HTML, code, or remote resources.
- `Table`: up to 12 ordered columns and 64 displayed rows. Column types are `text`, `number`, and `boolean`; any cell can be `null`. Use unique stable row and column IDs that start with a letter and contain only letters, digits, `_` or `-` (up to 48 characters). Supply each row exactly once in `order`; every row has exactly the named columns. Keep IDs when values or ordering change.
- Both components need a plain `label` and an absolute dataset binding. A surface can contain up to eight data views, not inside repeated templates. The ordinary 32 KiB surface limit still applies.
- Tables are **read-only**, but the model uses stable paths such as `/table/rows/worker_a/runs` so future cell edits do not depend on the displayed row order. For agent-driven updates, use `updateDataModel` with the returned IDs and revision; to store a null cell, replace its row or dataset (wire null at an individual path deletes that property).
