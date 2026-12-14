// Must be the very first import: this runs dotenv's .env loading as a side
// effect. ES module imports are all evaluated before this file's own body
// runs, so if this weren't first, ./api/_lib/firebaseAdmin (pulled in below,
// transitively, by the lobby handlers) would read process.env.
// FIREBASE_SERVICE_ACCOUNT_KEY before .env had populated it.
import 'dotenv/config';

import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import createCheckoutSessionHandler from './api/create-checkout-session';
import verifyPaymentHandler from './api/verify-payment';
import lobbyMaintenanceHandler from './api/lobby-maintenance';
import createLobbyHandler from './api/create-lobby';
import joinLobbyHandler from './api/join-lobby';
import addLobbyMemberHandler from './api/add-lobby-member';
import startLobbyHandler from './api/start-lobby';
import finishLobbyHandler from './api/finish-lobby';
import deleteLobbyHandler from './api/delete-lobby';
import setLobbyParsHandler from './api/set-lobby-pars';
import lobbyNotificationsHandler from './api/lobby-notifications';

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  app.post("/api/create-checkout-session", (req, res) => createCheckoutSessionHandler(req, res));
  app.post("/api/verify-payment", (req, res) => verifyPaymentHandler(req, res));

  app.all("/api/lobby-maintenance", (req, res) => lobbyMaintenanceHandler(req, res));
  app.post("/api/create-lobby", (req, res) => createLobbyHandler(req, res));
  app.post("/api/join-lobby", (req, res) => joinLobbyHandler(req, res));
  app.post("/api/add-lobby-member", (req, res) => addLobbyMemberHandler(req, res));
  app.post("/api/start-lobby", (req, res) => startLobbyHandler(req, res));
  app.post("/api/finish-lobby", (req, res) => finishLobbyHandler(req, res));
  app.post("/api/delete-lobby", (req, res) => deleteLobbyHandler(req, res));
  app.post("/api/set-lobby-pars", (req, res) => setLobbyParsHandler(req, res));
  app.all("/api/lobby-notifications", (req, res) => lobbyNotificationsHandler(req, res));

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
