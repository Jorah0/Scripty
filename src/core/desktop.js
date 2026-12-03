/* What Scripty does differently on Linux, kept free of Electron so tests can ask for either OS. */
'use strict';
const fs = require('fs');
const path = require('path');

/** Chromium switches the OS needs before the app is ready. Linux: the table read's voices come from speech-dispatcher, which Chromium leaves off unless asked. */
const switches = platform => (platform === 'linux' ? ['enable-speech-dispatcher'] : []);

/** One argument of a desktop entry's Exec line: quoted, then the string escape on top, so a backslash is four (freedesktop Desktop Entry spec). */
function execArg(s) {
  if (/[\r\n]/.test(s)) throw new Error('A program path with a line break cannot start at sign-in.');
  return ('"' + s.replace(/[\\"`$]/g, c => '\\' + c) + '"').replace(/\\/g, '\\\\').replace(/%/g, '%%');
}

/** Start at sign-in on Linux (Electron's login item is Windows and macOS only): the entry names the program, or is removed. */
function setAutostart(file, exe) {
  if (!exe) return fs.rmSync(file, { force: true });
  const text = '[Desktop Entry]\nType=Application\nName=Scripty\nExec=' + execArg(exe) + ' --autostart\nX-GNOME-Autostart-enabled=true\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

module.exports = { switches, setAutostart };
