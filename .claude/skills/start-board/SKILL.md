---
name: start-board
description: Start the Content Hunter board server and keep watching it for requests the user sends from the board, so "Investigate deeper", "Find outliers", "Titles & thumbnails", "Outline the video" and questions are picked up as soon as they are clicked. Use when the user asks to start, open, run or restart the board or the server, to "start server with monitor", to watch or monitor the board, or asks "are you monitoring". Triggers on "start server", "start the board", "open the board", "watch the board", "monitor board requests", "are you monitoring".
---

# Start the board and watch it

Run from the repository root.

1. **Start the server.**
   ```
   node board/cli.mjs start
   ```
   Add `--no-open` if the user asked not to open a browser tab, or `--demo` for the sample topics. Then run `node board/cli.mjs status` and keep the URL it prints (normally `http://127.0.0.1:4488`).

2. **Arm the monitor.** If a monitor described as "content board requests" is already running in this session, don't start a second one. Otherwise start one with the Monitor tool:
   - command: `node board/cli.mjs watch`
   - description: `content board requests`
   - timeout_ms: `1800000` (30 minutes, the maximum)

   Each line it prints is a `TOPIC-ASK …` request from a click on the board.

3. **Report** in one or two lines: the board URL, how many topics and waiting requests `status` shows, and that the monitor is watching for 30 minutes. Mention `node board/cli.mjs stop` to stop the server.

4. **Pick up what is already waiting.** If `status` shows requests waiting, run `node board/cli.mjs asks` and handle them with the `content-hunt` skill (mode: board ask).

## While the session lasts

- **On each TOPIC-ASK event:** handle it with the `content-hunt` skill (mode: board ask). If you are busy with something else, finish the current step first, then answer it. Events are clicks, not replies to a question you asked.
- **When the monitor expires:** re-arm it the same way while the user is still working with the board. If they have moved on to unrelated work, stop re-arming it and say so in one line.
- **If `watch` exits early** (server stopped or crashed): run `node board/cli.mjs status`. If the server is down, start it again and re-arm the monitor once. If it fails again, tell the user and show the error.
- Requests sent while no monitor is running still reach you through the prompt hook as "[content board] …" context on the user's next message. Say so if the user asks whether you are watching the board.

## Stopping

Stop only what you started: the monitor by its task id (TaskStop), and the server with `node board/cli.mjs stop` when the user asks.
