const path = require('path');
const httpClient = require('./httpClient');
const xlsxReader = require('./xlsxReader');
const xlsxWriter = require('./xlsxWriter');
const aiClient = require('./aiClient');

const GOOGLE_BATCH_SIZE = 50;
const AI_BATCH_SIZE = 10;


function buildAddressArray({ street, houseNumber, postalCode, municipality, region, country }) {
    const locality = municipality || [postalCode, region].filter(Boolean).join(' ') || undefined;
    const streetName = street ? [street, houseNumber].filter(Boolean).join(' ') : undefined;
    return [
        undefined,
        municipality,
        undefined,
        country,
        locality,
        locality,
        streetName,
        houseNumber,
        postalCode
    ];
}

function extractAddressComponents(addressComponents) {
    return {
        street: addressComponents.find(c => c.types.includes('route'))?.long_name,
        houseNumber: addressComponents.find(c => c.types.includes('street_number'))?.long_name,
        postalCode: addressComponents.find(c => c.types.includes('postal_code'))?.long_name,
        municipality: addressComponents.find(c => c.types.includes('locality'))?.long_name,
        country: addressComponents.find(c => c.types.includes('country'))?.long_name,
        region: addressComponents.find(c => c.types.includes('administrative_area_level_1'))?.long_name,
    };
}

function isValidAddress({ street, municipality, postalCode }) {
    return Boolean(street && municipality && postalCode);
}

async function processInBatches(items, fn, batchSize, label) {
    const results = [];
    const startTime = Date.now();

    for (let i = 0; i < items.length; i += batchSize) {
        const batch = items.slice(i, i + batchSize);
        const batchResults = await Promise.all(batch.map(fn));
        results.push(...batchResults);

        const processed = Math.min(i + batchSize, items.length);
        const elapsed = (Date.now() - startTime) / 1000;
        const rate = processed / elapsed;
        const remaining = Math.ceil((items.length - processed) / rate);
        const eta = remaining > 60
            ? `${Math.floor(remaining / 60)}m ${remaining % 60}s`
            : `${remaining}s`;
        process.stdout.write(`\r[${label}] ${processed}/${items.length} — ETA: ${eta}   `);
    }

    if (items.length > 0) console.log();
    return results;
}

async function processGoogleAddress(address) {
    const maxRetries = 3;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            const responseData = await httpClient.callGoogleValidator(address);

            if (responseData.data?.status === 'OVER_QUERY_LIMIT') {
                if (attempt < maxRetries) {
                    const delay = 1000 * Math.pow(2, attempt);
                    await new Promise(resolve => setTimeout(resolve, delay));
                    continue;
                }
                return { success: false, source: address, data: [address, 'OVER_QUERY_LIMIT (max retries)'] };
            }

            if (responseData.data?.results?.length > 0) {
                const components = extractAddressComponents(responseData.data.results[0].address_components);
                if (!isValidAddress(components)) {
                    return { success: false, source: address, data: [address, 'Missing required fields'] };
                }
                return { success: true, source: address, data: buildAddressArray(components) };
            }

            return { success: false, source: address, data: [address, responseData.data?.status || 'ZERO_RESULTS'] };

        } catch (error) {
            if (attempt < maxRetries) {
                await new Promise(resolve => setTimeout(resolve, 1000 * Math.pow(2, attempt)));
                continue;
            }
            return { success: false, source: address, data: [address, error.message || String(error)] };
        }
    }
}

async function processAIAddress(address) {
    try {
        const parsed = await aiClient.parseAddressWithAI(address);
        if (parsed?.parsed === true) {
            if (!isValidAddress({ street: parsed.street, municipality: parsed.municipality, postalCode: parsed.postalCode })) {
                return { success: false, source: address, data: [address, 'AI: missing required fields'] };
            }
            return { success: true, source: address, data: buildAddressArray({
                street: parsed.street,
                houseNumber: parsed.houseNumber,
                postalCode: parsed.postalCode,
                municipality: parsed.municipality,
                region: parsed.region,
                country: parsed.country
            })};
        }
        return { success: false, source: address, data: [address, 'AI: address not parseable'] };
    } catch (error) {
        return { success: false, source: address, data: [address, error.message || String(error)] };
    }
}


async function readAndNormalizeAddresses() {

    const filePath = process.env.FILE_PATH_XLSX;
    const jsonData = xlsxReader.readXLSXFile(filePath);

    const validRows = jsonData
        .filter(row => row?.length > 0 && row[0]?.length > 0)
        .map(row => row[0]);

    // --- Deduplication ---
    const addressCounts = new Map();
    for (const addr of validRows) {
        addressCounts.set(addr, (addressCounts.get(addr) || 0) + 1);
    }
    const uniqueAddresses = [...addressCounts.keys()];
    console.log(`Found ${validRows.length} total rows, ${uniqueAddresses.length} unique addresses`);


    // --- Pass 1: Google API ---
    console.log(`\n[Pass 1] Google API — ${uniqueAddresses.length} addresses, batch of ${GOOGLE_BATCH_SIZE}`);
    const results1 = await processInBatches(uniqueAddresses, processGoogleAddress, GOOGLE_BATCH_SIZE, 'Pass 1');
    const pass1Ok = results1.filter(r => r.success);
    const toRetry1 = results1.filter(r => !r.success).map(r => r.source);
    console.log(`[Pass 1] OK: ${pass1Ok.length} | Failed: ${toRetry1.length}`);


    // --- Pass 2: Retry Google ---
    console.log(`\n[Pass 2] Retry Google — ${toRetry1.length} addresses, batch of ${GOOGLE_BATCH_SIZE}`);
    const results2 = await processInBatches(toRetry1, processGoogleAddress, GOOGLE_BATCH_SIZE, 'Pass 2');
    const pass2Ok = results2.filter(r => r.success);
    const toRetry2 = results2.filter(r => !r.success).map(r => r.source);
    console.log(`[Pass 2] OK: ${pass2Ok.length} | Failed: ${toRetry2.length}`);


    // --- Pass 3: Claude AI fallback ---
    console.log(`\n[Pass 3] Claude AI — ${toRetry2.length} addresses, batch of ${AI_BATCH_SIZE}`);
    const results3 = await processInBatches(toRetry2, processAIAddress, AI_BATCH_SIZE, 'Pass 3');
    const pass3Ok = results3.filter(r => r.success);
    const pass3Fail = results3.filter(r => !r.success);
    console.log(`[Pass 3] OK: ${pass3Ok.length} | Unrecoverable: ${pass3Fail.length}`);


    // --- Build result maps ---
    const successMap = new Map();
    const failureMap = new Map();

    for (const r of [...results1, ...results2, ...results3]) {
        if (r.success) {
            successMap.set(r.source, r.data);
            failureMap.delete(r.source);
        } else if (!successMap.has(r.source)) {
            failureMap.set(r.source, r.data[1] || 'unresolved');
        }
    }


    // --- Expand by frequency (preserves all original rows) ---
    const addressList = [];
    const unrecoverableList = [];

    for (const [addr, count] of addressCounts) {
        if (successMap.has(addr)) {
            for (let i = 0; i < count; i++) addressList.push(successMap.get(addr));
        } else {
            const error = failureMap.get(addr) || 'unresolved';
            for (let i = 0; i < count; i++) unrecoverableList.push([addr, error]);
        }
    }

    console.log(`\nSummary: ${addressList.length} normalized, ${unrecoverableList.length} unrecoverable`);

    const outputHeaders = ['ADDRESS_TYPE', 'MUNICIPALITY', 'STREET_TYPE', 'COUNTRY', 'DISTRICT', 'LOCALITY', 'STREET', 'HOUSE_NUMBER', 'POSTAL_CODE'];
    xlsxWriter.writeXLSXFile(path.resolve('output', 'output.xlsx'), 'Addresses', addressList, outputHeaders);

    const errorHeaders = ['ADDRESS', 'ERROR'];
    xlsxWriter.writeXLSXFile(path.resolve('output', 'outputErrors.xlsx'), 'DiscardedAddresses', unrecoverableList, errorHeaders);

}

module.exports.readAndNormalizeAddresses = readAndNormalizeAddresses;

// Exported for unit testing
module.exports._buildAddressArray = buildAddressArray;
module.exports._extractAddressComponents = extractAddressComponents;
module.exports._isValidAddress = isValidAddress;
module.exports._processInBatches = processInBatches;
module.exports._processGoogleAddress = processGoogleAddress;
module.exports._processAIAddress = processAIAddress;
