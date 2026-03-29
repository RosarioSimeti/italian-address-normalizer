const xlsx = require('xlsx');
const fs = require('fs');
const path = require('path');

/**
 * Writes data to an XLSX file.
 * @param {string} filePath - The path to the XLSX file to be created.
 * @param {string} sheetName - The name of the sheet to write data to.
 * @param {Array<Array<any>>} data - An array of arrays, where each inner array represents a row of data.
 * @param {string[]} headers - an optional array of header to add.
 */
function writeXLSXFile(filePath, sheetName, data, headers) {
  try {
    // Create a new workbook
    const workbook = xlsx.utils.book_new();

    // Convert the data to a worksheet
    let worksheet;
    if (headers) {
        // Create a worksheet with headers as the first row
        const headerRow = [headers];
        const dataWithHeaders = headerRow.concat(data);
        worksheet = xlsx.utils.aoa_to_sheet(dataWithHeaders);

    } else {
        worksheet = xlsx.utils.aoa_to_sheet(data);
    }

    // Add the worksheet to the workbook
    xlsx.utils.book_append_sheet(workbook, worksheet, sheetName);

    // Ensure the output directory exists
    fs.mkdirSync(path.dirname(filePath), { recursive: true });

    // Write the workbook to a file
    xlsx.writeFile(workbook, filePath);

    console.log(`XLSX file created successfully at: ${filePath}`);
  } catch (error) {
    console.error('Error writing XLSX file:', error);
    throw error;
  }
}

module.exports.writeXLSXFile = writeXLSXFile;
