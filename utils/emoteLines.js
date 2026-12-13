// Text lines for the emote commands.
// Each emote has:
//   starters: how the person does it (self line)     -> 10
//   endings:  how it ends (used by both lines)        -> 10
//   verbs:    how they do it to someone (mention line) -> 10
// That gives 100 self lines and 100 mention lines per emote.
// {user} is the person who ran the command, {target} is the mentioned person.
const EMOTES = {
  blush: {
    starters: ['is blushing', 'turned red', 'is going pink', "can't look up", 'hides their face', 'is blushing hard', 'went red as a tomato', 'is flustered', 'is too shy right now', 'is blushing so much'],
    endings: ['right now.', 'again.', 'for no reason.', 'in front of everyone.', 'like a rose.', 'and looks away.', 'helplessly.', 'all over the place.', 'out of nowhere.', 'dramatically.'],
    verbs: ['blushes at', 'gets flustered by', 'goes red for', "can't stop blushing at", 'hides from', 'looks away from', 'is shy around', 'blushes when near', 'goes pink for', 'is embarrassed by']
  },
  cry: {
    starters: ['is crying', 'is sobbing', 'broke down in tears', 'is tearing up', 'cries quietly', 'is crying dramatically', 'can not stop crying', 'is in tears', 'is bawling', 'is wiping their tears'],
    endings: ['again.', 'right now.', 'over nothing.', 'in the corner.', 'for a long time.', 'into a tissue.', 'dramatically.', 'in silence.', 'and sniffles.', 'like a baby.'],
    verbs: ['cries because of', 'breaks down because of', 'is heartbroken by', 'sobs over', 'cries with', 'is in tears because of', 'can not stop crying about', 'cries when near', 'is hurt by', 'tears up over']
  },
  dance: {
    starters: ['is dancing', 'starts dancing', 'busts a move', 'is grooving', 'is shaking it', 'does a little dance', 'is dancing non-stop', 'dances like nobody is watching', 'is moving to the beat', 'is doing the wiggle'],
    endings: ['right now.', 'with full energy.', 'to the music.', 'in the middle of the chat.', 'happily.', 'like a pro.', 'again.', 'without a care.', 'on the spot.', 'like it is a concert.'],
    verbs: ['dances with', 'busts a move with', 'grooves with', 'shakes it with', 'joins', 'dances around', 'does a duet with', 'dances in front of', 'vibes with', 'twirls with']
  },
  pout: {
    starters: ['is pouting', 'puffs their cheeks', 'is sulking', 'crosses their arms', 'is pouting hard', 'refuses to talk', 'is giving the silent treatment', 'is not happy', 'is making a face', 'is sulking in the corner'],
    endings: ['right now.', 'again.', 'for no reason.', 'dramatically.', 'in the chat.', 'like a little kid.', 'and turns away.', 'forever.', 'out loud.', 'with a glare.'],
    verbs: ['pouts at', 'sulks at', 'gives the silent treatment to', 'is not talking to', 'turns away from', 'is upset with', 'crosses arms at', 'glares at', 'refuses to look at', 'is annoyed at']
  },
  shrug: {
    starters: ['shrugs', 'gives a shrug', 'shrugs it off', "doesn't know", 'shrugs helplessly', 'raises their shoulders', 'shrugs with a shrug', "says 'idk'", 'just shrugs', 'shrugs and looks away'],
    endings: ['right now.', 'again.', 'and moves on.', 'at that.', 'without a care.', 'like whatever.', 'slowly.', 'with a sigh.', 'in the chat.', 'completely.'],
    verbs: ['shrugs at', "doesn't care about", 'shrugs off', 'is unsure about', 'shrugs when asked about', 'shrugs at the idea of', 'gives a shrug to', 'is clueless about', 'does not know what to say about', 'shrugs when near']
  },
  sleepy: {
    starters: ['is sleepy', 'is yawning', 'is falling asleep', "can't keep their eyes open", 'is so tired', 'is dozing off', 'is nodding off', 'is half asleep', 'needs a nap', 'is sleepwalking'],
    endings: ['right now.', 'again.', 'in the chat.', 'on the keyboard.', 'zzz.', 'for a long time.', 'at this hour.', 'and rubs their eyes.', 'completely.', 'slowly.'],
    verbs: ['is too sleepy for', 'falls asleep during', 'yawns at', 'is bored and sleepy around', 'is too tired to talk to', 'snores near', 'falls asleep next to', 'is sleepy because of', 'nods off near', 'yawns when talking to']
  },
  smile: {
    starters: ['is smiling', 'smiles brightly', 'gives a warm smile', 'is grinning softly', 'smiles at everyone', 'is beaming', 'has a happy smile', 'is smiling ear to ear', 'smiles quietly', 'is all smiles'],
    endings: ['right now.', 'again.', 'for no reason.', 'in the chat.', 'happily.', 'warmly.', 'at the screen.', 'with joy.', 'and waves.', 'today.'],
    verbs: ['smiles at', 'beams at', 'gives a warm smile to', 'is happy to see', 'smiles when talking to', 'grins at', 'is glad to see', 'smiles softly at', 'brightens up for', 'cheers up for']
  },
  smug: {
    starters: ['is smug', 'looks smug', 'has a smug face', 'smirks', 'is being smug', 'looks very pleased', 'is smirking', 'is too smug', 'has a know-it-all look', 'looks proud'],
    endings: ['right now.', 'again.', 'about it.', 'in the chat.', 'as usual.', 'like they won.', 'with a smirk.', 'and leans back.', 'completely.', 'for a while.'],
    verbs: ['smirks at', 'is smug about', 'looks smug at', 'gloats to', 'is too pleased with', 'shows off to', 'is smug around', 'taunts', 'rubs it in for', 'smirks when near']
  },
  thumbsup: {
    starters: ['gives a thumbs up', 'is giving a thumbs up', 'thumbs up', 'approves', 'says yes with a thumbs up', 'thumbs up for this', 'gives the thumbs up', 'likes this', 'agrees with a thumbs up', 'is all thumbs up'],
    endings: ['right now.', 'again.', 'to everyone.', 'in the chat.', 'without a doubt.', 'like a boss.', 'happily.', 'for sure.', 'completely.', 'with a grin.'],
    verbs: ['gives a thumbs up to', 'approves of', 'is proud of', 'supports', 'cheers for', 'likes what', 'backs up', 'is happy with', 'agrees with', 'gives a thumbs up for']
  },
  wag: {
    starters: ['is wagging their tail', 'wags happily', 'is wagging', 'wags their tail fast', 'is so excited', 'is wagging like a puppy', 'can not stop wagging', 'wags with joy', 'is bouncing with a wag', 'wags excitedly'],
    endings: ['right now.', 'again.', 'in the chat.', 'happily.', 'like a puppy.', 'for a long time.', 'with a big smile.', 'at everyone.', 'completely.', 'nonstop.'],
    verbs: ['wags at', 'is excited to see', 'wags happily for', 'wags tail at', 'is happy around', 'wags for', 'is excited about', 'wags around', 'jumps and wags for', 'is wagging for']
  },
  thinking: {
    starters: ['is thinking', 'is thinking hard', 'strokes their chin', 'is deep in thought', 'is pondering', 'hmmm', 'is thinking about it', 'is lost in thought', 'is considering it', 'is thinking very carefully'],
    endings: ['right now.', 'again.', 'about it.', 'for a moment.', 'in silence.', 'and frowns.', 'carefully.', 'with a finger on the chin.', 'deeply.', 'for a while.'],
    verbs: ['is thinking about', 'is pondering', 'is considering', 'is unsure about', 'questions', 'is thinking about what', 'is not sure about', 'is weighing up', 'is thinking over', 'has doubts about']
  },
  triggered: {
    starters: ['is triggered', 'is so triggered', 'is shaking with rage', 'is angry', 'is losing it', 'is fuming', 'is shouting', 'is seeing red', 'is about to explode', 'is triggered beyond words'],
    endings: ['right now.', 'again.', 'in the chat.', 'over nothing.', 'like crazy.', 'in all caps.', 'completely.', 'and walks away.', 'dramatically.', 'for real.'],
    verbs: ['is triggered by', 'is shaking because of', 'loses it over', 'is furious about', 'is angry at', 'is triggered when near', 'is fuming over', 'is shouting at', 'is seeing red because of', 'can not handle']
  },
  teehee: {
    starters: ['giggles', 'teehees', 'is giggling', 'giggles quietly', 'covers their mouth and giggles', 'is laughing softly', 'hehe', 'is giggling uncontrollably', 'does a little giggle', 'is giggling mischievously'],
    endings: ['right now.', 'again.', 'in the chat.', 'to themselves.', 'happily.', 'like a schoolgirl.', 'at nothing.', 'with a wink.', 'a lot.', 'mischievously.'],
    verbs: ['giggles at', 'teehees at', 'is giggling with', 'laughs softly at', 'hehes at', 'is teasing', 'is giggling because of', 'giggles when near', 'laughs at', 'is giggling around']
  },
  deredere: {
    starters: ['is being dere dere', 'is being sweet', 'acts all lovey', 'is gushing', 'is being very cute', 'is blushing sweetly', 'is being so sweet today', 'is being adorable', 'acts lovey-dovey', 'is being affectionate'],
    endings: ['right now.', 'again.', 'in the chat.', 'happily.', 'with stars in their eyes.', 'a lot.', 'completely.', 'like an anime character.', 'for no reason.', 'warmly.'],
    verbs: ['is sweet to', 'is lovey-dovey with', 'gushes over', 'is adorable around', 'is being sweet to', 'is affectionate with', 'is cute with', 'melts for', 'is all sweetness with', 'is lovey around']
  },
  thonking: {
    starters: ['is thonking', 'is doing a big thonk', 'thonks', 'is thinking very hard', 'is thonking deeply', 'thonks really hard', 'is in a big think', 'is thonking seriously', 'does a thonk', 'is stuck in a thonk'],
    endings: ['right now.', 'again.', 'about it.', 'in the chat.', 'for a moment.', 'slowly.', 'with a serious face.', 'deeply.', 'for a long time.', 'in silence.'],
    verbs: ['thonks about', 'is thonking over', 'is thonking about what', 'is confused by', 'thonks at', 'is stuck thonking about', 'is weighing up', 'thonks when near', 'is doubting', 'thonks about the idea of']
  },
  scoff: {
    starters: ['scoffs', 'is scoffing', 'says pfft', 'gives a scoff', 'rolls their eyes', 'scoffs loudly', 'is unimpressed', 'scoffs at it', 'says yeah right', 'huffs and scoffs'],
    endings: ['right now.', 'again.', 'in the chat.', 'at that.', 'dramatically.', 'and looks away.', 'like they do not care.', 'in disbelief.', 'completely.', 'out loud.'],
    verbs: ['scoffs at', 'is unimpressed by', 'rolls their eyes at', 'says pfft to', 'scoffs when talking to', 'is not buying what', 'scoffs at the claim by', 'is unbothered by', 'dismisses', 'scoffs at']
  },
  happy: {
    starters: ['is happy', 'is so happy', 'is jumping with joy', 'is beaming', 'feels great', 'is excited', 'is in a good mood', 'is overjoyed', 'is smiling happily', 'is very pleased'],
    endings: ['right now.', 'again.', 'today.', 'in the chat.', 'for no reason.', 'with a big smile.', 'completely.', 'like a kid.', 'a lot.', 'and dances.'],
    verbs: ['is happy to see', 'is happy about', 'cheers for', 'is glad about', 'is so happy because of', 'is excited about', 'is happy with', 'celebrates', 'is glad to talk to', 'is happy for']
  },
  thumbs: {
    starters: ['gives thumbs', 'is showing thumbs', 'holds up a thumb', 'thumbs', 'is giving a thumb', 'gives two thumbs up', 'shows a thumb', 'thumbs it', 'is all thumbs', 'gives a good thumb'],
    endings: ['right now.', 'again.', 'to the chat.', 'for sure.', 'without a doubt.', 'happily.', 'completely.', 'with a grin.', 'like a champ.', 'in approval.'],
    verbs: ['gives thumbs to', 'approves of', 'thumbs up for', 'holds a thumb up for', 'is supportive of', 'gives a thumb to', 'cheers for', 'backs', 'shows approval of', 'thumbs up near']
  },
  grin: {
    starters: ['grins', 'is grinning', 'gives a big grin', 'grins widely', 'is grinning mischievously', 'grins ear to ear', 'flashes a grin', 'is grinning sneakily', 'has a wide grin', 'is grinning happily'],
    endings: ['right now.', 'again.', 'in the chat.', 'happily.', 'for no reason.', 'like a cat.', 'completely.', 'with teeth.', 'a lot.', 'mischievously.'],
    verbs: ['grins at', 'is grinning at', 'grins when talking to', 'flashes a grin at', 'grins mischievously at', 'grins because of', 'grins around', 'is grinning with', 'grins for', 'shows a grin to']
  },
  laugh: {
    starters: ['is laughing', 'laughs out loud', 'is cracking up', 'is laughing hard', 'is dying laughing', 'bursts out laughing', 'is laughing so much', 'is rolling on the floor laughing', 'laughs loudly', 'is laughing uncontrollably'],
    endings: ['right now.', 'again.', 'in the chat.', 'at this.', 'for a long time.', 'non-stop.', 'at nothing.', 'and wipes tears.', 'completely.', 'like crazy.'],
    verbs: ['laughs at', 'is laughing at', 'cracks up at', 'is dying laughing at', 'laughs with', 'laughs when talking to', 'is laughing because of', 'bursts out laughing at', 'is rolling on the floor at', 'laughs when near']
  },
  angry: {
    starters: ['is angry', 'is so angry', 'is mad', 'is furious', 'is fuming', 'is grumpy', 'is getting angry', 'is seething', 'is annoyed', 'is angrily typing'],
    endings: ['right now.', 'again.', 'in the chat.', 'about it.', 'at the screen.', 'and slams the table.', 'completely.', 'loudly.', 'for real.', 'like a storm.'],
    verbs: ['is angry at', 'is mad at', 'is furious with', 'yells at', 'is annoyed with', 'is seething at', 'is fuming at', 'gets angry at', 'is upset with', 'is cross with']
  },
  agree: {
    starters: ['agrees', 'nods in agreement', 'is agreeing', 'says yes', 'agrees completely', 'is nodding along', 'totally agrees', 'says exactly', 'is in full agreement', 'says true'],
    endings: ['right now.', 'again.', 'in the chat.', 'completely.', 'without a doubt.', 'with a nod.', 'for sure.', 'strongly.', 'every time.', 'with a smile.'],
    verbs: ['agrees with', 'nods in agreement with', 'is in agreement with', 'says yes to', 'backs up', 'is on the same page as', 'agrees with the point by', 'says true to', 'supports what', 'nods along with']
  },
  disagree: {
    starters: ['disagrees', 'shakes their head', 'says no', 'is disagreeing', 'objects', 'disagrees strongly', 'says nope', 'shakes head no', 'is not having it', 'disagrees completely'],
    endings: ['right now.', 'again.', 'in the chat.', 'completely.', 'without a doubt.', 'with a frown.', 'for sure.', 'strongly.', 'every time.', 'firmly.'],
    verbs: ['disagrees with', 'shakes their head at', 'says no to', 'objects to', 'is not agreeing with', 'argues with', 'disagrees with what', 'rejects', 'says nope to', 'pushes back on']
  }
};

// One random self line: "{user} {starter} {ending}"
function selfLine(key, user) {
  const emote = EMOTES[key];
  const starter = emote.starters[Math.floor(Math.random() * emote.starters.length)];
  const ending = emote.endings[Math.floor(Math.random() * emote.endings.length)];
  return `**${user}** ${starter} ${ending}`;
}

// One random mention line: "{user} {verb} {target} {ending}"
function mentionLine(key, user, target) {
  const emote = EMOTES[key];
  const verb = emote.verbs[Math.floor(Math.random() * emote.verbs.length)];
  const ending = emote.endings[Math.floor(Math.random() * emote.endings.length)];
  return `**${user}** ${verb} **${target}** ${ending}`;
}

module.exports = { EMOTES, selfLine, mentionLine };
