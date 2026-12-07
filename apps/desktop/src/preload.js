// @ts-check
// What the web app may ask the desktop app for (`window.nidusDesktop`, typed in
// apps/web/src/lib/desktop.ts). The page stays sandboxed with no Node access;
// each call goes over IPC, and the main process checks it came from a Nidus page.
const { contextBridge, ipcRenderer } = require("electron");

/** @param {string} channel @param {(value: any) => void} listener */
function subscribe(channel, listener) {
  /** @param {unknown} _event @param {any} value */
  const handler = (_event, value) => listener(value);
  ipcRenderer.on(channel, handler);
  return () => {
    ipcRenderer.removeListener(channel, handler);
  };
}

/** @type {Record<string, unknown>} */
const bridge = {
  platform: process.platform,
  arch: process.arch,
  version: (process.argv.find((arg) => arg.startsWith("--nidus-version=")) ?? "").split("=")[1] || null,
  /** @param {"light" | "dark"} mode */
  setTheme: (mode) => ipcRenderer.send("theme:set", mode),
  /** @param {number} count */
  setBadge: (count) => ipcRenderer.send("badge:set", count),
  /** @param {{ title: string, body: string, path: string }} notice */
  notify: (notice) => ipcRenderer.send("notify", notice),
  updates: {
    /** @param {unknown} release */
    install: (release) => ipcRenderer.invoke("updates:install", release),
    /** @param {(fraction: number) => void} listener */
    onProgress: (listener) => subscribe("updates:progress", listener),
  },
};

if (process.platform === "darwin") {
  bridge.invoiceReader = {
    status: () => ipcRenderer.invoke("invoice:status"),
    /** @param {unknown} input */
    read: (input) => ipcRenderer.invoke("invoice:read", input),
    /** @param {(line: string) => void} listener */
    onProgress: (listener) => subscribe("invoice:progress", listener),
  };
}

contextBridge.exposeInMainWorld("nidusDesktop", bridge);
