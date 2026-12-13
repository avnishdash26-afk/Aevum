'use strict';
// Each rule has an id, a weight (points) and a test. A rule counts once, however many times it matches.
// Weights add up. The filter decides allow, flag or block from the total (see filter.js).

const STRONG_PLATFORMS = /\b(instagram|telegram|whatsapp|snapchat|tiktok|facebook|messenger|skype|viber|wechat|onlyfans|linkedin|kik)\b/;
const WEAK_PLATFORMS = 'insta|ig|dc|discord|tg|wa|snap|fb|yt|youtube|twitter|reddit|pinterest|signal';
const CONTEXT = 'my|add|follow|find|dm|msg|text|message|id|user|username|handle|profile|account|on|at|pm|inbox';

const RULES = [
  {
    id: 'platform-strong', weight: 40, label: 'Names a social platform',
    test: t => STRONG_PLATFORMS.test(t)
  },
  {
    id: 'platform-context', weight: 40, label: 'Short platform name used as a contact',
    test: t => new RegExp(`\\b(${CONTEXT})\\b\\W*(\\w+\\W+){0,2}?(${WEAK_PLATFORMS})\\b`).test(t)
      || new RegExp(`\\b(${WEAK_PLATFORMS})\\b\\W*(id|name|user|username|handle|account|profile)\\b`).test(t)
  },
  {
    id: 'handle', weight: 80, label: 'Gives a handle or username',
    test: t => /(^|\s)@[a-z0-9._]{3,}/.test(t)
      || /\b(handle|username|user name|user id|my id|id is)\b\W*[a-z0-9._]*[0-9._][a-z0-9._]{2,}/.test(t)
  },
  {
    id: 'handle-words', weight: 50, label: 'Mentions a handle or ID (no value clearly given)',
    test: t => /\b(handle|username|user name|user id|my id|id is)\b\W*[a-z]{3,}/.test(t)
  },
  {
    id: 'phone', weight: 70, label: 'Looks like a phone number',
    test: t => /(\+\d{1,3}[\s-]?)?(\d[\s-]?){7,14}\d/.test(t) || /\d{8,15}/.test(t)
  },
  {
    id: 'email', weight: 80, label: 'Looks like an email address',
    test: t => /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/.test(t)
      || /\w+\s+(at|@)\s+\w+\s+(dot|\.)\s+(com|in|org|net|co)\b/.test(t)
  },
  {
    id: 'link', weight: 70, label: 'Contains a link or invite',
    test: t => /(https?:\/\/|www\.|discord\.gg|t\.me|wa\.me|bit\.ly|tinyurl\.com|instagr\.am)/.test(t)
  },
  {
    id: 'discord-id', weight: 70, label: 'Looks like a Discord ID',
    test: t => /\b\d{17,20}\b/.test(t)
  },
  {
    id: 'contact-request', weight: 50, label: 'Asks someone to contact them',
    test: t => /\b(add me|dm me|pm me|msg me|message me|text me|call me|hit me up|follow me|find me|look me up|check my|inbox me|hmu)\b/.test(t)
  },
  {
    id: 'self-disclosure', weight: 50, label: 'Shares personal details',
    test: t => /\b(i live in|i live at|my address|where i live|i am from|i'm from|im from|my real name|my name is|my school|i study at|i go to|my college|my city|my town|my location|my number|my phone|my age is)\b/.test(t)
  },
  {
    id: 'own-profile', weight: 50, label: 'Refers to their own profile',
    test: t => /\bmy (insta|ig|dc|discord|tg|wa|snap|fb|yt|account|profile)\b/.test(t)
  }
];

module.exports = { RULES };
