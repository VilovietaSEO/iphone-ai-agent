# Capability adapters

Keep the JSON file alongside your private agent settings, for example at `~/.config/aa-personal-assistant/capabilities.json`. Set `EA_CAPABILITY_SETTINGS` to its absolute path, then restart the agent. Keep the file owned by the Mac account that runs the agent and writable only by that account. The bindings select which adapter serves a capability. Omit a binding to use the built-in implementation. Set it to `null` to turn that capability off. An unavailable replacement is reported as unavailable. It never silently switches accounts.

The first capability is `calendar.readWindow`. The same selection is used for Calendar requests in Messages, meeting reminders, the coding harness, and the Life workspace agenda. Custom Calendar bindings are read-only. The assistant's built-in Calendar write shortcuts are hidden when its Calendar reader is replaced or disabled.

## HTTP API

This file points Calendar at an owner-selected HTTPS API. The named environment variable is optional. If it is specified, the agent sends its value as a bearer token to that endpoint. Keep secrets in the environment.

```json
{
  "version": 1,
  "bindings": { "calendar.readWindow": "my-calendar" },
  "adapters": {
    "my-calendar": {
      "transport": "http",
      "url": "https://calendar.example.org/v1/events",
      "method": "GET",
      "bearerEnv": "MY_CALENDAR_TOKEN"
    }
  }
}
```

Remote APIs use HTTPS. For a local API, you can also use HTTP on `127.0.0.1` or `[::1]`. The agent rejects redirects.

The Calendar request contains ISO 8601 `from` and `to` timestamps with offsets and optional `search` text. HTTP adapters send them as query parameters for GET or a JSON body for POST. An optional `parameters` map renames the requested inputs. When supplied, it forwards only the mapped inputs. An optional `arguments` object supplies static provider parameters. GET accepts scalar arguments. A POST endpoint must provide a read operation.

## MCP or CLI

The same binding can point to either adapter definition below.

- **MCP** uses an already connected remote or stdio server. Add it through the existing MCP settings and use the exact namespaced tool name from its catalog. The tool must explicitly advertise that it is read-only. The agent applies the same `parameters` and `arguments` mapping as the HTTPS adapter and consumes the MCP structured result or single JSON text result.

  ```json
  {
    "transport": "mcp",
    "tool": "mycalendar__list_events",
    "parameters": { "from": "timeMin", "to": "timeMax", "search": "query" },
    "arguments": { "calendarId": "primary" }
  }
  ```

- **CLI** runs an absolute executable path with fixed arguments and writes a single Calendar request as JSON to standard input. The executable writes one JSON response to standard output. There is no shell or model-generated command line. Only explicitly mapped environment variables are passed to the child. Choose a program you trust to run on the agent's Mac.

  ```json
  {
    "transport": "cli",
    "command": "/opt/local/bin/my-calendar-adapter",
    "args": ["read-window"],
    "environment": { "CALENDAR_TOKEN": "MY_CALENDAR_TOKEN" }
  }
  ```

## Calendar response

An adapter can return this version 1 result directly.

```json
{
  "calendars": [
    {
      "id": "work",
      "label": "Work Calendar",
      "events": [
        {
          "id": "review-12",
          "title": "Project review",
          "start": "2026-12-16T14:30:00-07:00",
          "end": "2026-12-16T15:00:00-07:00",
          "updatedAt": "2026-12-15T17:25:00Z"
        }
      ]
    }
  ]
}
```

Use stable calendar and event IDs. For an all-day event, use dates such as `2026-12-16` for both times, with an exclusive end date. Optional event fields are `status` (`confirmed`, `tentative`, or `cancelled`), `location`, and `attendees` (entries with optional `name`, `email`, `self`, and `response`). Return a calendar with an empty `events` list for a verified empty window. Set `partial: true` at the top level or on a calendar when some results could not be read. An empty window and an unavailable read have different outcomes.

For an API or MCP tool that returns a different JSON shape, attach a projection to the binding. This example maps a result containing `items` with nested start and end timestamps. The paths are JSON Pointers. An empty pointer selects the whole response. A continuation value at `nextPage` marks the result as partial. For sources that require pagination or more complex normalization, an adapter program can gather the requested window and return the canonical response directly.

```json
{
  "calendar.readWindow": {
    "adapter": "my-calendar",
    "projection": {
      "id": "work",
      "label": "Work Calendar",
      "events": "/items",
      "nextPage": "/nextPageToken",
      "fields": {
        "id": "/id",
        "title": "/summary",
        "start": "/start/dateTime",
        "end": "/end/dateTime",
        "updatedAt": "/updated"
      }
    }
  }
}
```

To return to the built-in reader, remove `calendar.readWindow` from `bindings` and restart. The agent keeps the previous snapshot until the selected reader successfully saves a new one. Reminders and meeting follow-ups use only the selected reader’s snapshot. Ask for your saved calendar if the reader is disconnected or disabled.
