const axios = require('axios');
const { HttpsProxyAgent } = require('https-proxy-agent');

function callGoogleValidator(address) {
    const url = 'https://maps.googleapis.com/maps/api/geocode/json';

    const config = {
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        timeout: 5000,
        params: {
            key: process.env.GOOGLE_API_KEY,
            address: address,
            language: 'IT'
        },
    };

    if (process.env.PROXY_URL) {
        config.httpsAgent = new HttpsProxyAgent(process.env.PROXY_URL);
    }

    return axios.get(url, config);
}

module.exports.callGoogleValidator = callGoogleValidator;
