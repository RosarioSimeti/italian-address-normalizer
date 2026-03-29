require('dotenv').config();

const REQUIRED_ENV_VARS = ['FILE_PATH_XLSX', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY'];
const missing = REQUIRED_ENV_VARS.filter(key => !process.env[key]);
if (missing.length > 0) {
    console.error(`Missing required environment variables: ${missing.join(', ')}`);
    console.error('Copy .env.example to .env and fill in the required values.');
    process.exit(1);
}

const addressValidator = require('./addressValidator');

addressValidator.readAndNormalizeAddresses()
    .catch(err => {
        console.error('Fatal error:', err.message || err);
        process.exit(1);
    });
