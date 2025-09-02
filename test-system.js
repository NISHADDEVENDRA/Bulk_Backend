/**
 * Quick System Test Script
 * Run this to verify all components are working
 */

const mongoose = require('mongoose');
const Contact = require('./models/Contact');
const Doc = require('./models/Doc');
const DocChunk = require('./models/DocChunk');
require('dotenv').config();

async function testSystem() {
  try {
    console.log('🧪 Testing Bulk Calling Agent System...\n');

    // 1. Test MongoDB Connection
    console.log('1️⃣ Testing MongoDB Connection...');
    await mongoose.connect(process.env.MONGO_URI);
    console.log('✅ MongoDB Connected Successfully!\n');

    // 2. Test Models
    console.log('2️⃣ Testing Database Models...');
    
    // Test Contact model
    const contactCount = await Contact.countDocuments();
    console.log(`✅ Contact model: ${contactCount} contacts found`);
    
    // Test Doc model
    const docCount = await Doc.countDocuments();
    console.log(`✅ Doc model: ${docCount} documents found`);
    
    // Test DocChunk model
    const chunkCount = await DocChunk.countDocuments();
    console.log(`✅ DocChunk model: ${chunkCount} chunks found`);

    // 3. Test Vector Search (if index exists)
    console.log('\n3️⃣ Testing Vector Search...');
    try {
      // Create a test vector
      const testVector = Array.from({ length: 1536 }, () => Math.random() - 0.5);
      
      const result = await DocChunk.aggregate([
        {
          $vectorSearch: {
            queryVector: testVector,
            path: "vector",
            numCandidates: 5,
            limit: 3,
            index: "vector_search_index"
          }
        },
        { $limit: 1 }
      ]);
      
      if (result.length > 0) {
        console.log('✅ Vector search is working!');
      } else {
        console.log('⚠️ Vector search returned no results (this is normal if no documents exist)');
      }
    } catch (error) {
      if (error.message.includes('vector_search_index')) {
        console.log('❌ Vector search index not found - You need to create it in MongoDB Atlas');
        console.log('📋 Go to: Atlas → Search → Create Search Index');
        console.log('📋 Use the JSON configuration provided in the setup guide');
      } else {
        console.log('⚠️ Vector search test failed:', error.message);
      }
    }

    // 4. Test Environment Variables
    console.log('\n4️⃣ Testing Environment Variables...');
    const requiredVars = [
      'MONGO_URI',
      'OPENAI_API_KEY',
      'OZONETEL_ACCOUNT_SID',
      'OZONETEL_API_KEY',
      'OZONETEL_API_TOKEN'
    ];
    
    let allVarsPresent = true;
    requiredVars.forEach(varName => {
      if (process.env[varName]) {
        console.log(`✅ ${varName}: Configured`);
      } else {
        console.log(`❌ ${varName}: Missing`);
        allVarsPresent = false;
      }
    });

    // 5. Summary
    console.log('\n🎯 System Test Summary:');
    if (allVarsPresent) {
      console.log('✅ All environment variables are configured');
    } else {
      console.log('❌ Some environment variables are missing');
    }
    
    if (contactCount > 0 || docCount > 0) {
      console.log('✅ Database has data');
    } else {
      console.log('⚠️ Database is empty - upload some test data');
    }

    console.log('\n🚀 System is ready for testing!');
    console.log('📱 Start your frontend and backend servers');
    console.log('📚 Upload a PDF document and some contacts');
    console.log('📞 Test the calling campaign functionality');

  } catch (error) {
    console.error('💥 System test failed:', error.message);
    
    if (error.message.includes('ETIMEOUT')) {
      console.log('\n🌐 Network Issue Detected:');
      console.log('   - Check if MongoDB Atlas is accessible');
      console.log('   - Try using a different network');
      console.log('   - Verify IP whitelist in Atlas');
    }
  } finally {
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
      console.log('\n🔌 Disconnected from MongoDB');
    }
  }
}

// Run the test
if (require.main === module) {
  testSystem();
}

module.exports = { testSystem };
