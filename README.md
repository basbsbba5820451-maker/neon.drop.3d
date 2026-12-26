# Neon Drop 3D Co-op

Run with Node.js 18 or newer. From this folder run `node server.cjs` and open http://localhost:3000. No packages need to be installed.

Select Multiplayer co-op, then Create room. Other players open the same server address, select Multiplayer co-op and enter the room code. Up to eight players share a cooperative arena. Solo mode is still available.

For players on the same network, use the host computer's local network address with port 3000. For internet play, deploy this folder to a Node.js hosting service with support for long-lived HTTP responses. Set the start command to `node server.cjs`; the server reads the `PORT` environment variable. Share the resulting HTTPS address. Use one server instance because rooms live in memory and are cleared when it restarts. GitHub Pages alone cannot run the room server.

Controls and Xbox controller support are the same as solo play. Players cooperate against the arena rivals and the Golden boss. Players cannot tag each other. Room codes are shown in the match HUD.
