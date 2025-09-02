const express = require('express');
const multer = require('multer');
const XLSX = require('xlsx');
const router = express.Router();
const Contact = require('../models/Contact');

const upload = multer({ storage: multer.memoryStorage() });

// @route   GET /api/contacts
// @desc    Get all contacts
router.get('/', async (req, res) => {
  try {
    const contacts = await Contact.find().sort({ createdAt: -1 }).lean();
    res.json(contacts);
  } catch (error) {
    console.error('Error fetching contacts:', error);
    res.status(500).json({ error: 'Failed to fetch contacts' });
  }
});

// @route   POST /api/contacts
// @desc    Create contacts from JSON array
router.post('/', async (req, res) => {
  try {
    const { contacts } = req.body;
    if (!Array.isArray(contacts) || !contacts.length) {
      return res.status(400).json({ error: 'Contacts array is required' });
    }

    const contactsToInsert = contacts.map(c => ({
      name: c.name || c.Name,
      phoneNumber: String(c.phoneNumber || c.PhoneNumber || '').replace(/\s+/g, '')
    })).filter(c => c.name && c.phoneNumber);

    if (!contactsToInsert.length) {
      return res.status(400).json({ error: 'No valid contacts found' });
    }

    const result = await Contact.insertMany(contactsToInsert, { ordered: false });
    res.status(201).json({ 
      message: `Successfully created ${result.length} contacts.`,
      inserted: result.length,
      contacts: result
    });
  } catch (error) {
    console.error('Error creating contacts:', error);
    res.status(500).json({ error: 'Failed to create contacts', details: error.message });
  }
});

// @route   POST /api/contacts/upload
// @desc    Upload bulk contacts from CSV/Excel file
router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).send({ message: 'No file uploaded.' });
    }

    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const contacts = XLSX.utils.sheet_to_json(sheet);

    if (!contacts.length) {
      return res.status(400).send({ message: 'The file is empty or has an invalid format.' });
    }

    const contactsToInsert = contacts.map(c => ({
      name: c.name || c.Name,
      phoneNumber: String(c.phoneNumber || c.PhoneNumber || '').replace(/\s+/g, '') // Remove spaces
    })).filter(c => c.name && c.phoneNumber);

    if (!contactsToInsert.length) {
      return res.status(400).send({ message: 'No valid contacts found in file.' });
    }

    const result = await Contact.insertMany(contactsToInsert, { ordered: false });
    res.status(201).send({ 
      message: `Successfully uploaded ${result.length} contacts.`,
      inserted: result.length
    });
  } catch (error) {
    console.error('Error processing file:', error);
    res.status(500).send({ message: 'Error processing file. Please ensure it has "name" and "phoneNumber" columns.' });
  }
});

// @route   DELETE /api/contacts/:id
// @desc    Delete a contact
router.delete('/:id', async (req, res) => {
  try {
    const contact = await Contact.findByIdAndDelete(req.params.id);
    if (!contact) {
      return res.status(404).json({ error: 'Contact not found' });
    }
    res.json({ message: 'Contact deleted successfully' });
  } catch (error) {
    console.error('Error deleting contact:', error);
    res.status(500).json({ error: 'Failed to delete contact' });
  }
});

module.exports = router;