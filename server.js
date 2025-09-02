require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');

// Initialize app
const app = express();

// Connect to Database
connectDB();

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// Define Routes
app.use('/api/contacts', require('./routes/contactRoutes'));
app.use('/api/calls', require('./routes/callRoutes'));
app.use('/api/docs', require('./routes/docRoutes'));

app.get('/', (req, res) => {
  res.send('Backend server is running!');
});

const PORT = process.env.PORT || 5001;

app.listen(PORT, () => console.log(`Server started  port ${PORT}`));