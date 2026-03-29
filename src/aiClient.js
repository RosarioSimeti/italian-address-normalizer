const Anthropic = require('@anthropic-ai/sdk');

const client = new Anthropic();

const SYSTEM_PROMPT = `You are an expert in Italian addresses. You are given a raw address string, potentially malformed, abbreviated, or incomplete. Try to interpret it and return ONLY a valid JSON object (no markdown, no explanations) with this structure:
{
  "parsed": true,
  "street": "street/square/avenue name (without house number)",
  "houseNumber": "house number or null if absent",
  "postalCode": "5-digit postal code or null if not deducible",
  "municipality": "municipality name",
  "province": "province abbreviation (2 uppercase letters)",
  "region": "region name",
  "country": "Italy"
}
If you cannot interpret the address with reasonable certainty, return:
{"parsed": false}`;

async function parseAddressWithAI(rawAddress) {
    const prompt = `Address to parse: "${rawAddress}"`;

    const message = await client.messages.create({
        model: 'haiku',
        max_tokens: 256,
        messages: [
            { role: 'user', content: SYSTEM_PROMPT + '\n\n' + prompt }
        ]
    });

    const rawText = message.content[0].text.trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '');

    const result = JSON.parse(rawText);
    return result;
}

module.exports.parseAddressWithAI = parseAddressWithAI;
