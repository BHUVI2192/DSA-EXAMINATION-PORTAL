const bcrypt = require('bcryptjs');
const env = require('../config/env');

const hashPassword = (plain) => bcrypt.hash(plain, env.BCRYPT_ROUNDS);
const verifyPassword = (plain, hash) => bcrypt.compare(plain, hash);

// Used to keep login timing similar when the account does not exist.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

module.exports = { hashPassword, verifyPassword, DUMMY_HASH };
