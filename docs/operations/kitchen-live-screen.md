# Inspecting the live Kitchen display

The Kitchen dashboard is shown by Chromium running on the Raspberry Pi named
`kitchen`. Opening the production URL in a new browser is not the same view: it
does not use the Pi's registered display session or its portrait viewport.

## Confirm the active screen

Use the SSH alias to reach the Pi and check its kiosk browser and display size:

```sh
ssh kitchen "hostname; ps -eo pid,args | grep '[c]hromium.*--kiosk'"
ssh kitchen "DISPLAY=:0 xrandr --current | head -n 5"
```

The display registry on Behemoth can confirm which named screen last checked in
and the dimensions reported by the app:

```sh
ssh beh "docker exec prism-db psql -U prism -d prism -Atc \"select d.name, coalesce(l.name, 'default'), d.screen_width, d.screen_height, d.last_seen_at from displays d left join layouts l on l.id = d.dashboard_id order by d.last_seen_at desc nulls last\""
```

## Capture the actual screen

`scrot` captures the active X11 display without changing the kiosk session.
Copy the image locally and open it in the image viewer:

```sh
ssh kitchen "DISPLAY=:0 scrot -o /tmp/kitchen-live-screen.png"
scp kitchen:/tmp/kitchen-live-screen.png /tmp/kitchen-live-screen.png
```

In Codex, inspect `/tmp/kitchen-live-screen.png` with the image viewer. Copy it
to a durable task artifact location before attaching it to a report because
`/tmp` can be cleared.

## Check weather output

The API response helps distinguish an LLM generation problem from a display
problem. A `summaryFailed: true` value means the widget is expected to show the
original NWS headline instead of a summary.

```sh
ssh kitchen 'bash -s' <<'SH'
url=$(ps -eo args | awk '/chromium.*--kiosk/ { for (i = 1; i <= NF; i++) if ($i ~ /^https?:\/\//) { print $i; exit } }')
test -n "$url"
curl -fsS "${url%/}/api/weather" | jq '{alerts: [.alerts[]? | {title, summary, summaryFailed}], outlookProse, outlookProseFailed}'
SH
```

Use the Pi screenshot as the final display check after a release. It verifies
the actual kiosk dimensions, registered display session, and rendered content
together.
