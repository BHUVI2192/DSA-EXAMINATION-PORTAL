const env = require('../src/config/env');
env.assertRuntime();

const app = require('../src/app');

module.exports = app;

