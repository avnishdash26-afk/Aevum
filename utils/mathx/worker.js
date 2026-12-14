'use strict';
// Runs one !mathx input in a separate thread, so a long calculation cannot stop the bot from answering others.
const { parentPort, workerData } = require('worker_threads');
const { C } = require('./engine');
const { route } = require('./router');

const vars = {};
for (const [name, v] of Object.entries(workerData.vars || {})) vars[name] = new C(v.re, v.im);
parentPort.postMessage(route(workerData.body, vars));
