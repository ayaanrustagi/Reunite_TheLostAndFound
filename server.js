/**
 * @file server.js
 * @description Local web server. On Vercel the static files are served by the
 * host and api/index.js handles the API, so this file only runs on a laptop.
 * @authors Ayaan Rustagi, Sree Kondapalli, Tushaar Singh
 */

require('dotenv').config();
const express = require('express');
const path = require('path');
const connectDB = require('./backend/db');
const api = require('./backend/app');

const app = express();
const PORT = process.env.PORT || 3000;
const PAGES = ['index.html', 'login.html', 'camera.html'];
const PUBLIC_FOLDERS = ['assets', 'src', 'styles'];

// Only named folders are public, so backend code and .env are never served.
PUBLIC_FOLDERS.forEach(folder => {
    app.use(`/${folder}`, express.static(path.join(__dirname, folder)));
});
PAGES.forEach(page => {
    app.get(`/${page}`, (req, res) => res.sendFile(path.join(__dirname, page)));
});
app.use((req, res, next) => (req.path.startsWith('/api') ? api(req, res, next) : next()));
app.get('*path', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

connectDB().then(() => {
    app.listen(PORT, () => console.log(`REUNITE running at http://localhost:${PORT}`));
}).catch(err => {
    console.error('DB connection failed:', err);
    process.exit(1);
});
