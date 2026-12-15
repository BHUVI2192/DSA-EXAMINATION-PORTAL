const TOPICS = [
  'ARRAYS',
  'STRINGS',
  'STACKS',
  'QUEUES',
  'LINKED_LISTS',
  'BINARY_TREES',
  'BST',
  'GRAPHS',
  'HASHING',
  'PRIORITY_QUEUES',
];

const TOPIC_LABELS = {
  ARRAYS: 'Arrays and Dynamic Arrays',
  STRINGS: 'Strings and Structures',
  STACKS: 'Stack Applications',
  QUEUES: 'Queues and Circular Queues',
  LINKED_LISTS: 'Singly and Doubly Linked Lists',
  BINARY_TREES: 'Binary Trees and Traversals',
  BST: 'Binary Search Trees',
  GRAPHS: 'Graphs and Traversals',
  HASHING: 'Hashing',
  PRIORITY_QUEUES: 'Priority Queues / Leftist Trees',
};

// Questions per topic in the fixed 15-question bank
const TOPIC_QUESTION_COUNTS = {
  ARRAYS: 2,
  STRINGS: 1,
  STACKS: 2,
  QUEUES: 1,
  LINKED_LISTS: 2,
  BINARY_TREES: 2,
  BST: 1,
  GRAPHS: 2,
  HASHING: 1,
  PRIORITY_QUEUES: 1,
};

const LANGUAGES = ['c', 'cpp', 'java', 'python'];

const EXAM_TITLE = 'Learning Activity 1: Competitive Programming Assignments';

module.exports = { TOPICS, TOPIC_LABELS, TOPIC_QUESTION_COUNTS, LANGUAGES, EXAM_TITLE };
