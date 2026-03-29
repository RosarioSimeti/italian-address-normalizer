jest.mock('../src/httpClient');
jest.mock('../src/aiClient');

const httpClient = require('../src/httpClient');
const aiClient = require('../src/aiClient');
const {
    _buildAddressArray: buildAddressArray,
    _extractAddressComponents: extractAddressComponents,
    _isValidAddress: isValidAddress,
    _processInBatches: processInBatches,
    _processGoogleAddress: processGoogleAddress,
    _processAIAddress: processAIAddress,
} = require('../src/addressValidator');

// Silence output during tests
beforeAll(() => {
    jest.spyOn(process.stdout, 'write').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
    jest.restoreAllMocks();
});

// ─────────────────────────────────────────────────
// Suite 1: buildAddressArray
// ─────────────────────────────────────────────────
describe('buildAddressArray', () => {

    test('complete case with all fields', () => {
        const result = buildAddressArray({
            street: 'Via Roma', houseNumber: '5', postalCode: '20100',
            municipality: 'Milano', region: 'Lombardia', country: 'Italia'
        });
        expect(result).toHaveLength(9);
        expect(result[1]).toBe('Milano');          // MUNICIPALITY
        expect(result[3]).toBe('Italia');           // COUNTRY
        expect(result[4]).toBe('Milano');           // DISTRICT
        expect(result[5]).toBe('Milano');           // LOCALITY
        expect(result[6]).toBe('Via Roma 5');       // STREET
        expect(result[7]).toBe('5');                // HOUSE_NUMBER
        expect(result[8]).toBe('20100');            // POSTAL_CODE
    });

    test('missing house number — street name without number', () => {
        const result = buildAddressArray({
            street: 'Via Roma', houseNumber: undefined, postalCode: '20100',
            municipality: 'Milano', region: 'Lombardia', country: 'Italia'
        });
        expect(result[6]).toBe('Via Roma');
        expect(result[7]).toBeUndefined();
    });

    test('missing municipality — locality from postalCode+region', () => {
        const result = buildAddressArray({
            street: 'Via Roma', houseNumber: '5', postalCode: '20100',
            municipality: undefined, region: 'Lombardia', country: 'Italia'
        });
        expect(result[1]).toBeUndefined();
        expect(result[4]).toBe('20100 Lombardia');
        expect(result[5]).toBe('20100 Lombardia');
    });

    test('postalCode only without region — locality = postalCode only (no "undefined")', () => {
        const result = buildAddressArray({
            street: 'Via Roma', houseNumber: '5', postalCode: '20100',
            municipality: undefined, region: undefined, country: 'Italia'
        });
        expect(result[4]).toBe('20100');
        expect(result[4]).not.toContain('undefined');
    });

    test('missing street — streetName undefined', () => {
        const result = buildAddressArray({
            street: undefined, houseNumber: '5', postalCode: '20100',
            municipality: 'Milano', region: 'Lombardia', country: 'Italia'
        });
        expect(result[6]).toBeUndefined();
    });

    test('all undefined — no "undefined" string in result', () => {
        const result = buildAddressArray({
            street: undefined, houseNumber: undefined, postalCode: undefined,
            municipality: undefined, region: undefined, country: undefined
        });
        result.forEach(val => {
            if (val !== undefined) {
                expect(String(val)).not.toContain('undefined');
            }
        });
    });

    test('always 9-element array', () => {
        const result = buildAddressArray({});
        expect(result).toHaveLength(9);
    });
});


// ─────────────────────────────────────────────────
// Suite 2: extractAddressComponents
// ─────────────────────────────────────────────────
describe('extractAddressComponents', () => {

    const makeComponent = (type, long_name, short_name) =>
        ({ types: [type], long_name, short_name: short_name || long_name });

    test('complete Google response — extracts all fields', () => {
        const components = [
            makeComponent('route', 'Via Roma'),
            makeComponent('street_number', '5'),
            makeComponent('postal_code', '20100'),
            makeComponent('locality', 'Milano'),
            makeComponent('country', 'Italia'),
            makeComponent('administrative_area_level_1', 'Lombardia'),
        ];
        const result = extractAddressComponents(components);
        expect(result.street).toBe('Via Roma');
        expect(result.houseNumber).toBe('5');
        expect(result.postalCode).toBe('20100');
        expect(result.municipality).toBe('Milano');
        expect(result.country).toBe('Italia');
        expect(result.region).toBe('Lombardia');
    });

    test('partial Google response without route — street = undefined', () => {
        const components = [
            makeComponent('locality', 'Milano'),
            makeComponent('postal_code', '20100'),
        ];
        const result = extractAddressComponents(components);
        expect(result.street).toBeUndefined();
        expect(result.municipality).toBe('Milano');
    });

    test('empty array — all fields undefined', () => {
        const result = extractAddressComponents([]);
        expect(result.street).toBeUndefined();
        expect(result.houseNumber).toBeUndefined();
        expect(result.postalCode).toBeUndefined();
        expect(result.municipality).toBeUndefined();
        expect(result.country).toBeUndefined();
        expect(result.region).toBeUndefined();
    });
});


// ─────────────────────────────────────────────────
// Suite 3: isValidAddress
// ─────────────────────────────────────────────────
describe('isValidAddress', () => {

    test('all fields present → true', () => {
        expect(isValidAddress({ street: 'Via Roma', municipality: 'Milano', postalCode: '20100' })).toBe(true);
    });

    test('missing street → false', () => {
        expect(isValidAddress({ street: undefined, municipality: 'Milano', postalCode: '20100' })).toBe(false);
    });

    test('missing municipality → false', () => {
        expect(isValidAddress({ street: 'Via Roma', municipality: undefined, postalCode: '20100' })).toBe(false);
    });

    test('missing postalCode → false', () => {
        expect(isValidAddress({ street: 'Via Roma', municipality: 'Milano', postalCode: undefined })).toBe(false);
    });

    test('empty strings → false', () => {
        expect(isValidAddress({ street: '', municipality: 'Milano', postalCode: '20100' })).toBe(false);
    });
});


// ─────────────────────────────────────────────────
// Suite 4: processGoogleAddress
// ─────────────────────────────────────────────────
describe('processGoogleAddress', () => {

    const validGoogleResponse = {
        data: {
            results: [{
                address_components: [
                    { types: ['route'], long_name: 'Via Roma' },
                    { types: ['street_number'], long_name: '5' },
                    { types: ['postal_code'], long_name: '20100' },
                    { types: ['locality'], long_name: 'Milano' },
                    { types: ['country'], long_name: 'Italia' },
                    { types: ['administrative_area_level_1'], long_name: 'Lombardia' },
                ]
            }]
        }
    };

    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(global, 'setTimeout').mockImplementation(fn => { fn(); return 0; });
    });

    afterEach(() => {
        global.setTimeout.mockRestore();
    });

    test('valid response → success: true with structured data', async () => {
        httpClient.callGoogleValidator.mockResolvedValue(validGoogleResponse);
        const result = await processGoogleAddress('Via Roma 5, Milano');
        expect(result.success).toBe(true);
        expect(result.source).toBe('Via Roma 5, Milano');
        expect(result.data).toHaveLength(9);
    });

    test('ZERO_RESULTS → success: false', async () => {
        httpClient.callGoogleValidator.mockResolvedValue({ data: { results: [], status: 'ZERO_RESULTS' } });
        const result = await processGoogleAddress('nonexistent address');
        expect(result.success).toBe(false);
        expect(result.data[1]).toBe('ZERO_RESULTS');
    });

    test('response with missing required fields → success: false', async () => {
        httpClient.callGoogleValidator.mockResolvedValue({
            data: {
                results: [{
                    address_components: [
                        { types: ['locality'], long_name: 'Milano' },
                        // missing route and postal_code
                    ]
                }]
            }
        });
        const result = await processGoogleAddress('partial address');
        expect(result.success).toBe(false);
        expect(result.data[1]).toBe('Missing required fields');
    });

    test('OVER_QUERY_LIMIT then success → retry and success: true', async () => {
        httpClient.callGoogleValidator
            .mockResolvedValueOnce({ data: { status: 'OVER_QUERY_LIMIT', results: [] } })
            .mockResolvedValueOnce(validGoogleResponse);
        const result = await processGoogleAddress('Via Roma 5, Milano');
        expect(result.success).toBe(true);
        expect(httpClient.callGoogleValidator).toHaveBeenCalledTimes(2);
    });

    test('network error → success: false with error message', async () => {
        httpClient.callGoogleValidator.mockRejectedValue(new Error('Network Error'));
        const result = await processGoogleAddress('Via Roma 5, Milano');
        expect(result.success).toBe(false);
        expect(result.data[1]).toBe('Network Error');
    });
});


// ─────────────────────────────────────────────────
// Suite 5: processAIAddress
// ─────────────────────────────────────────────────
describe('processAIAddress', () => {

    const validAIResponse = {
        parsed: true,
        street: 'Via Roma',
        houseNumber: '5',
        postalCode: '20100',
        municipality: 'Milano',
        province: 'MI',
        region: 'Lombardia',
        country: 'Italia'
    };

    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('parsed: true with valid fields → success: true', async () => {
        aiClient.parseAddressWithAI.mockResolvedValue(validAIResponse);
        const result = await processAIAddress('Via Roma 5 Milano');
        expect(result.success).toBe(true);
        expect(result.source).toBe('Via Roma 5 Milano');
        expect(result.data).toHaveLength(9);
    });

    test('parsed: true but missing required fields → success: false', async () => {
        aiClient.parseAddressWithAI.mockResolvedValue({
            parsed: true,
            street: 'Via Roma',
            postalCode: null,      // missing postalCode
            municipality: null,    // missing municipality
        });
        const result = await processAIAddress('Via Roma, ???');
        expect(result.success).toBe(false);
        expect(result.data[1]).toBe('AI: missing required fields');
    });

    test('parsed: false → success: false', async () => {
        aiClient.parseAddressWithAI.mockResolvedValue({ parsed: false });
        const result = await processAIAddress('xyz 123 abc');
        expect(result.success).toBe(false);
        expect(result.data[1]).toBe('AI: address not parseable');
    });

    test('API error → success: false with error message', async () => {
        aiClient.parseAddressWithAI.mockRejectedValue(new Error('API timeout'));
        const result = await processAIAddress('Via Roma 5 Milano');
        expect(result.success).toBe(false);
        expect(result.data[1]).toBe('API timeout');
    });
});


// ─────────────────────────────────────────────────
// Suite 6: processInBatches
// ─────────────────────────────────────────────────
describe('processInBatches', () => {

    test('processes all items and returns results', async () => {
        const items = ['a', 'b', 'c'];
        const fn = jest.fn(x => Promise.resolve(x.toUpperCase()));
        const results = await processInBatches(items, fn, 10, 'test');
        expect(results).toEqual(['A', 'B', 'C']);
        expect(fn).toHaveBeenCalledTimes(3);
    });

    test('respects batch size — processes in groups', async () => {
        const items = ['a', 'b', 'c', 'd', 'e'];
        const callOrder = [];
        const fn = jest.fn(x => {
            callOrder.push(x);
            return Promise.resolve(x);
        });
        await processInBatches(items, fn, 2, 'test');
        expect(fn).toHaveBeenCalledTimes(5);
        expect(callOrder).toEqual(['a', 'b', 'c', 'd', 'e']);
    });

    test('empty array → returns empty array', async () => {
        const fn = jest.fn();
        const results = await processInBatches([], fn, 10, 'test');
        expect(results).toEqual([]);
        expect(fn).not.toHaveBeenCalled();
    });
});
