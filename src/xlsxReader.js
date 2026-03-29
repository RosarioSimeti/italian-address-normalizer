const xlsx = require('xlsx');

/**
 * Reads and processes rows from an XLSX file.
 * @param {string} filePath - The path to the XLSX file.
 * @param {string} [sheetName] - The name of the sheet to read (optional, defaults to the first sheet).
 */
function readXLSXFile(filePath, sheetName) {
  try {
    // Load the workbook
    const workbook = xlsx.readFile(filePath);

    // Get the sheet name
    const sheet = sheetName ? workbook.Sheets[sheetName] : workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) {
        throw new Error(`Sheet "${sheetName}" not found in workbook.`);
    }
    // Convert the sheet data to JSON
    const jsonData = xlsx.utils.sheet_to_json(sheet, { header: 1 });

    return jsonData;
  } catch (error) {
    console.error('Error reading XLSX file:', error);
    throw error;
  }
}

module.exports.readXLSXFile = readXLSXFile;