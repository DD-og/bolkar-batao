'use strict';
// Sample data so a judge can try the app in 30 seconds. Loaded only when the
// store is empty (or from "Load demo class" in the teacher screen). Teachers
// create their own classes and assignments from the UI; nothing in the viva
// logic depends on this file.

function demoData() {
  const classId = 'cla_demo8b';
  const asgId = 'asg_demophoto';
  const students = [
    { id: 'stu_aarav', name: 'Aarav Shah', roll: 12, lang: 'mix' },
    { id: 'stu_diya', name: 'Diya Patel', roll: 7, lang: 'en' },
    { id: 'stu_kabir', name: 'Kabir Verma', roll: 19, lang: 'mix' },
    { id: 'stu_meera', name: 'Meera Joshi', roll: 23, lang: 'hi' },
    { id: 'stu_rohan', name: 'Rohan Desai', roll: 31, lang: 'mix' }
  ];
  const questions = [
    {
      id: 'q1',
      text: 'Why are leaves green?',
      modelAnswer: 'Leaves are green because they contain chlorophyll, a green pigment found in chloroplasts.',
      concepts: 'chlorophyll | klorofil | chlorofil | क्लोरोफिल | पर्णहरित | green pigment',
      wrongIdeas: 'chloroplast is green colour',
      misconception: '',
      hint: 'it is a green pigment inside the chloroplast, and its name starts with "chloro"'
    },
    {
      id: 'q2',
      text: 'What do plants need to make their food?',
      modelAnswer: 'Plants need sunlight, water and carbon dioxide to make food by photosynthesis.',
      concepts: 'sunlight | sun light | sun | light | धूप | सूरज | प्रकाश ; water | pani | paani | पानी | जल ; carbon dioxide | co2 | carbondioxide | कार्बन डाइऑक्साइड',
      wrongIdeas: '',
      misconception: 'plants give out oxygen at night also, even without sunlight',
      hint: 'think of three things: one from the sky, one from the soil, one from the air'
    },
    {
      id: 'q3',
      text: 'Where does the oxygen released in photosynthesis come from?',
      modelAnswer: 'The oxygen comes from water molecules that are split using light energy.',
      concepts: 'water | pani | paani | पानी | h2o | जल ; split | break | todna | tootna | टूट | breaks',
      wrongIdeas: 'carbon dioxide | co2',
      misconception: '',
      hint: 'it is not from the air the plant takes in, it comes from what the roots absorb'
    },
    {
      id: 'q4',
      text: 'What is the food made by plants called?',
      modelAnswer: 'Plants make glucose, a type of sugar, which is stored as starch.',
      concepts: 'glucose | gluckose | ग्लूकोज़ | ग्लूकोज | sugar | shakkar | शर्करा',
      wrongIdeas: '',
      misconception: '',
      hint: 'it is a kind of sugar'
    }
  ];
  const answers = {
    stu_aarav: { q1: 'Because of chloroplast', q2: 'Sunlight and water', q3: 'From carbon dioxide', q4: 'Glucose' },
    stu_diya: { q1: 'Chlorophyll pigment', q2: 'Sunlight, water and carbon dioxide', q3: 'Water is split', q4: 'Glucose, stored as starch' },
    stu_kabir: { q1: 'Because of sun', q2: 'Soil', q3: 'Air', q4: '' },
    stu_meera: { q1: 'पत्तियों में क्लोरोफिल होता है', q2: 'धूप, पानी और कार्बन डाइऑक्साइड', q3: 'हवा से', q4: 'ग्लूकोज' },
    stu_rohan: { q1: '', q2: '', q3: '', q4: '' }
  };
  return {
    classes: [{ id: classId, name: 'Class 8-B', grade: '8', subject: 'Science', school: 'Demo School, Ahmedabad', students, createdAt: Date.now() }],
    assignments: [{
      id: asgId, classId, title: 'Photosynthesis – homework 3', topic: 'photosynthesis',
      durationMin: 3, mode: 'classroom', questions, createdAt: Date.now()
    }],
    submissions: students.map((s) => ({ id: `sub_${s.id}`, assignmentId: asgId, studentId: s.id, answers: answers[s.id], via: 'typed', createdAt: Date.now() })),
    sessions: []
  };
}

module.exports = { demoData };
