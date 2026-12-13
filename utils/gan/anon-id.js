'use strict';
// Anonymous IDs look like "Anonymous-9823". The number is 1 to 999999 and never has leading zeros.
const MIN = 1;
const MAX = 999999;

function randomNumber() {
  return Math.floor(Math.random() * (MAX - MIN + 1)) + MIN;
}

// Returns a new ID that isTaken() says is free. Throws if no free ID is found after many tries.
function generateAnonId(isTaken, maxTries = 1000) {
  for (let i = 0; i < maxTries; i++) {
    const id = `Anonymous-${randomNumber()}`;
    if (!isTaken(id)) return id;
  }
  throw new Error('Could not find a free anonymous ID');
}

function isValidAnonId(id) {
  return /^Anonymous-[1-9]\d{0,5}$/.test(String(id));
}

module.exports = { generateAnonId, isValidAnonId, MIN, MAX };
