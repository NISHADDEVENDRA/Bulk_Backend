/**
 * MongoDB Vector Search Index Setup Script
 * 
 * This script helps you create the necessary vector search index in MongoDB Atlas.
 * Run this after connecting to your MongoDB Atlas cluster.
 */

const mongoose = require('mongoose');
const DocChunk = require('../models/DocChunk');
require('dotenv').config();

async function setupVectorSearchIndex() {
  try {
    console.log('🔌 Connecting to MongoDB...');
    await mongoose.connect(process.env.MONGO_URI);
    console.log('✅ Connected to MongoDB');

    // Check if vector search index exists
    console.log('🔍 Checking for existing vector search index...');
    
    try {
      // Try to create the index (this will fail if it already exists)
      await DocChunk.collection.createIndex(
        { vector: "vector" },
        {
          name: "vector_search_index",
          vectorSize: 1536,
          vectorSearchOptions: {
            numDimensions: 1536,
            similarity: "cosine"
          }
        }
      );
      console.log('✅ Vector search index created successfully!');
    } catch (error) {
      if (error.message.includes('already exists')) {
        console.log('ℹ️ Vector search index already exists');
      } else {
        console.log('⚠️ Could not create index via code (this is normal for Atlas)');
        console.log('📋 You need to create it manually in MongoDB Atlas');
      }
    }

    // Test vector search functionality
    console.log('🧪 Testing vector search functionality...');
    
    try {
      // Create a test vector (1536 dimensions of random numbers)
      const testVector = Array.from({ length: 1536 }, () => Math.random() - 0.5);
      
      const result = await DocChunk.aggregate([
        {
          $vectorSearch: {
            queryVector: testVector,
            path: "vector",
            numCandidates: 10,
            limit: 5,
            index: "vector_search_index"
          }
        },
        { $limit: 1 }
      ]);
      
      console.log('✅ Vector search is working!');
      console.log(`📊 Found ${result.length} results`);
      
    } catch (error) {
      console.log('❌ Vector search test failed');
      console.log('💡 This usually means the index needs to be created in Atlas');
      console.log('📋 Error:', error.message);
    }

  } catch (error) {
    console.error('💥 Setup failed:', error.message);
  } finally {
    await mongoose.disconnect();
    console.log('🔌 Disconnected from MongoDB');
  }
}

// Run the setup
if (require.main === module) {
  setupVectorSearchIndex();
}

module.exports = { setupVectorSearchIndex };
