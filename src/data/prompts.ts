import type { TaskKind } from '../types/ielts';

export interface WritingPrompt {
  id: string;
  task: 'task1' | 'task2';
  topic: string;
  prompt: string;
}

export interface CuePcard {
  id: string;
  topic: string;
  bullets: string[];
}

export const WRITING_PROMPTS: WritingPrompt[] = [
  {
    id: 't1-students',
    task: 'task1',
    topic: 'Bar chart: international students',
    prompt:
      'The bar chart shows the number of international students enrolled at four universities (A, B, C, D) in 2010 and 2024. ' +
      'University A rose from 4,000 to 12,000. University B rose from 9,000 to 10,500. University C fell from 7,500 to 3,000. ' +
      'University D rose from 2,000 to 6,000. Summarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words.',
  },
  {
    id: 't1-energy',
    task: 'task1',
    topic: 'Line graph: energy sources',
    prompt:
      'The line graph shows the share of electricity generated from coal, gas and renewables in a country between 1990 and 2020. ' +
      'Coal fell steadily from about 60% to 20%. Gas rose from 10% to 35% between 1990 and 2010, then remained stable. ' +
      'Renewables grew slowly from 5% to 15% before accelerating after 2010 to reach 45% by 2020. Summarise the information. Write at least 150 words.',
  },
  {
    id: 't1-process',
    task: 'task1',
    topic: 'Process: recycling plastic',
    prompt:
      'The diagram illustrates the stages in a plastic bottle recycling process. Bottles are collected from households and sorted by type. ' +
      'They are then shredded into flakes, washed, and melted into pellets. Finally, the pellets are moulded into new bottles or fibres for clothing. ' +
      'Summarise the information by selecting and reporting the main features. Write at least 150 words.',
  },
  {
    id: 't1-table',
    task: 'task1',
    topic: 'Table: household spending',
    prompt:
      'The table shows average household spending on four categories (food, housing, transport, leisure) in three cities in 2000 and 2020. ' +
      'Housing accounted for the largest share in all three cities in both years, and rose most sharply in City X. ' +
      'Food spending fell as a share of income in every city. Summarise the main trends and make comparisons. Write at least 150 words.',
  },
  {
    id: 't2-tech',
    task: 'task2',
    topic: 'Discussion: technology and children',
    prompt:
      'Some people believe that children should learn to use computers and smartphones from a very young age. Others think that this is harmful to their development. ' +
      'Discuss both views and give your own opinion. Write at least 250 words.',
  },
  {
    id: 't2-work',
    task: 'task2',
    topic: 'Opinion: remote work',
    prompt:
      'Many employers now allow staff to work from home for most of the week. Do you think the advantages of this trend outweigh the disadvantages? ' +
      'Give reasons for your answer and include any relevant examples from your own knowledge or experience. Write at least 250 words.',
  },
  {
    id: 't2-urban',
    task: 'task2',
    topic: 'Problem/solution: urban congestion',
    prompt:
      'Traffic congestion in large cities is getting worse every year, causing pollution and wasting people’s time. What are the main causes of this problem, and what measures could governments take to solve it? ' +
      'Write at least 250 words.',
  },
  {
    id: 't2-education',
    task: 'task2',
    topic: 'Opinion: university funding',
    prompt:
      'Some people think that university education should be free for all students. Others believe students should pay for their own education. ' +
      'Discuss both views and give your opinion. Write at least 250 words.',
  },
];

export const PART1_QUESTIONS: string[] = [
  'Where is your hometown, and what do people there usually do in their free time?',
  'What subject are you studying, and why did you choose it?',
  'How often do you use public transport, and do you enjoy it?',
  'Do you prefer reading printed books or reading on a screen? Why?',
];

export const PART2_CUE_CARDS: CuePcard[] = [
  {
    id: 'cue-teacher',
    topic: 'Describe a teacher who had a big influence on you',
    bullets: [
      'who the teacher was and what subject they taught',
      'how you first met them',
      'what they did that was particularly helpful or memorable',
      'and explain how this experience has affected you',
    ],
  },
  {
    id: 'cue-journey',
    topic: 'Describe a journey you made that you particularly enjoyed',
    bullets: [
      'where you went and how you travelled',
      'who you went with',
      'what you saw or did along the way',
      'and explain why you enjoyed this journey so much',
    ],
  },
  {
    id: 'cue-goal',
    topic: 'Describe a goal you worked hard to achieve',
    bullets: [
      'what the goal was',
      'when you set it and why it mattered to you',
      'what obstacles you faced',
      'and explain how you felt when you finally achieved it',
    ],
  },
];

export const PART3_QUESTIONS: string[] = [
  'Why do some people find it difficult to learn a foreign language as adults?',
  'To what extent should governments invest in public libraries in the digital age?',
  'How might working patterns change in the next twenty years, and what effects might this have on society?',
  'Do you think social media has changed the way young people form friendships? Why or why not?',
];

export function randomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function promptsForTask(task: 'task1' | 'task2'): WritingPrompt[] {
  return WRITING_PROMPTS.filter((p) => p.task === task);
}

export function taskLabel(task: TaskKind): string {
  switch (task) {
    case 'task1':
      return 'Writing Task 1';
    case 'task2':
      return 'Writing Task 2';
    case 'part1':
      return 'Speaking Part 1';
    case 'part2':
      return 'Speaking Part 2';
    case 'part3':
      return 'Speaking Part 3';
  }
}
