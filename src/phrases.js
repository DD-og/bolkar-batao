'use strict';
// Everything the AI says, in three registers. The viva replies in the same
// mix the student last used: English, Hinglish (Latin script) or Hindi.
// Subject terms are kept as the teacher wrote them.

const P = {
  greet: {
    en: 'Hi {name}! Let us talk for about {mins} minutes about your {topic} homework. You can answer in English, Hindi, or a mix. Ready?',
    mix: 'Namaste {name}! Tumhare {topic} homework pe {mins} minute baat karenge. Hindi, English ya mix, jaise chaho bolo. Tayyar?',
    hi: 'नमस्ते {name}! तुम्हारे {topic} होमवर्क पर {mins} मिनट बात करेंगे। हिंदी, इंग्लिश या मिलाकर, जैसे चाहो बोलो। तैयार हो?'
  },
  ownWork: {
    en: 'For the question "{question}", you wrote: "{answer}". Can you explain that in your own words? Why is it so?',
    mix: 'Sawaal tha "{question}". Tumne likha: "{answer}". Isko apne shabdon mein samjhao, aisa kyun hota hai?',
    hi: 'सवाल था "{question}"। तुमने लिखा: "{answer}"। इसे अपने शब्दों में समझाओ, ऐसा क्यों होता है?'
  },
  ownWorkBlank: {
    en: 'You left "{question}" blank. No problem. What do you think the answer is?',
    mix: '"{question}" wala sawaal tumne khaali chhoda tha. Koi baat nahi. Tumhe kya lagta hai, answer kya hoga?',
    hi: '"{question}" वाला सवाल तुमने खाली छोड़ा था। कोई बात नहीं। तुम्हें क्या लगता है, जवाब क्या होगा?'
  },
  deeper: {
    en: 'Exactly right! One step further: where would you see {concept} in real life, or what would happen without it?',
    mix: 'Bilkul sahi! Ek step aage: {concept} real life mein kahan dikhta hai, ya iske bina kya hoga?',
    hi: 'बिल्कुल सही! एक कदम आगे: {concept} असल ज़िंदगी में कहाँ दिखता है, या इसके बिना क्या होगा?'
  },
  hint: {
    en: 'Close! Here is a hint: {hint}. Think again?',
    mix: 'Close! Ek hint: {hint}. Phir se socho?',
    hi: 'करीब हो! एक संकेत: {hint}। फिर से सोचो?'
  },
  autoHint: {
    en: 'the key word starts with "{start}"',
    mix: 'ek zaroori word "{start}" se shuru hota hai',
    hi: 'एक ज़रूरी शब्द "{start}" से शुरू होता है'
  },
  afterHintGood: {
    en: 'Yes, that is it. Well done.',
    mix: 'Haan, yahi! Bahut badhiya.',
    hi: 'हाँ, यही! बहुत बढ़िया।'
  },
  afterHintMoveOn: {
    en: 'Good try. Let us move on.',
    mix: 'Achha try! Chalo aage badhte hain.',
    hi: 'अच्छी कोशिश! चलो आगे बढ़ते हैं।'
  },
  misconception: {
    en: 'Okay, so that means {claim}. Right?',
    mix: 'Achha, toh matlab {claim}. Sahi?',
    hi: 'अच्छा, तो मतलब {claim}। सही?'
  },
  misconceptionAck: {
    en: 'Hmm, interesting. Okay!',
    mix: 'Hmm, interesting. Theek hai!',
    hi: 'हम्म, दिलचस्प। ठीक है!'
  },
  teachBack: {
    en: 'Now I am a bit confused. {question} Explain it to me like I am in class 5.',
    mix: 'Ab main thoda confused hoon. {question} Mujhe aise samjhao jaise main 5th class mein hoon.',
    hi: 'अब मैं थोड़ा उलझन में हूँ। {question} मुझे ऐसे समझाओ जैसे मैं पाँचवीं कक्षा में हूँ।'
  },
  teachBackFollow: {
    en: 'But I still do not get one thing: where does {concept} fit into this?',
    mix: 'Par ek cheez abhi bhi samajh nahi aayi: isme {concept} ka kya role hai?',
    hi: 'पर एक चीज़ अभी भी समझ नहीं आई: इसमें {concept} की क्या भूमिका है?'
  },
  teachBackFollowNoConcept: {
    en: 'But why does it happen that way? Tell me one reason.',
    mix: 'Par aisa hota kyun hai? Ek reason batao.',
    hi: 'पर ऐसा होता क्यों है? एक कारण बताओ।'
  },
  thanks: {
    en: 'Thanks, that helps!',
    mix: 'Thank you, ab samajh aaya!',
    hi: 'धन्यवाद, अब समझ आया!'
  },
  silence1: {
    en: 'No hurry, take your time. Want a hint? Just say yes.',
    mix: 'Koi baat nahi, aaram se socho. Hint chahiye? Bas haan bolo.',
    hi: 'कोई बात नहीं, आराम से सोचो। संकेत चाहिए? बस हाँ बोलो।'
  },
  lowConfidence: {
    en: 'Sorry, I could not hear that clearly. Can you say it again?',
    mix: 'Sorry, theek se sun nahi paayi. Ek baar phir bolo?',
    hi: 'माफ़ करना, ठीक से सुन नहीं पाई। एक बार फिर बोलो?'
  },
  typeInstead: {
    en: 'It is a bit noisy here. You can type your answer in the box instead.',
    mix: 'Yahan thoda shor hai. Chaho toh answer box mein likh do.',
    hi: 'यहाँ थोड़ा शोर है। चाहो तो जवाब बॉक्स में लिख दो।'
  },
  noisy: {
    en: 'It is noisy here. Hold the device close to your mouth, and press and hold the button while you speak.',
    mix: 'Yahan shor hai. Tablet muh ke paas rakho, aur button daba ke bolo.',
    hi: 'यहाँ शोर है। टैबलेट मुँह के पास रखो, और बटन दबाकर बोलो।'
  },
  confirm: {
    en: 'Did you say "{a}"?',
    mix: 'Tumne "{a}" bola?',
    hi: 'क्या तुमने "{a}" बोला?'
  },
  offTopic: {
    en: 'Ha! Let us come back to the question: {question}',
    mix: 'Haha! Wapas sawaal pe aate hain: {question}',
    hi: 'हाहा! वापस सवाल पर आते हैं: {question}'
  },
  moreDetail: {
    en: 'Tell me a little more. Why?',
    mix: 'Thoda aur batao, kyun?',
    hi: 'थोड़ा और बताओ, क्यों?'
  },
  dontKnowOk: {
    en: 'That is okay! Let us try another one.',
    mix: 'Theek hai, koi baat nahi! Agla dekhte hain.',
    hi: 'ठीक है, कोई बात नहीं! अगला देखते हैं।'
  },
  readAloud: {
    en: 'You used the word "{term}". What does that mean, in simple words?',
    mix: 'Tumne "{term}" bola. Yeh simple words mein kya hota hai?',
    hi: 'तुमने "{term}" बोला। यह आसान शब्दों में क्या होता है?'
  },
  close: {
    en: 'Brilliant, {name}! You explained things well. Your report has gone to your teacher. Please pass the tablet to the next student.',
    mix: 'Bahut badhiya, {name}! Tumne achhe se samjhaya. Report teacher ko chali gayi. Tablet next student ko de do.',
    hi: 'बहुत बढ़िया, {name}! तुमने अच्छे से समझाया। रिपोर्ट टीचर को चली गई। टैबलेट अगले विद्यार्थी को दे दो।'
  }
};

function say(key, lang, vars = {}) {
  const set = P[key];
  if (!set) return '';
  const tpl = set[lang] || set.mix || set.en;
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
}

// Speech-synthesis voice to ask the browser for, per register.
function voiceLang(lang) {
  return lang === 'en' ? 'en-IN' : 'hi-IN';
}

module.exports = { say, voiceLang, PHRASES: P };
