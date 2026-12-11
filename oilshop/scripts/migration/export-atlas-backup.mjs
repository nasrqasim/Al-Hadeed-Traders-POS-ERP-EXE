import mongodb from 'mongodb';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const { MongoClient, EJSON, BSON } = mongodb;
const ejsonSerializer = EJSON || BSON?.EJSON;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MONGODB_URI = "mongodb+srv://oilshop:Oil%233421@cluster0.68vjmln.mongodb.net/pos_system_db?retryWrites=true&w=majority";
const DB_NAME = "pos_system_db";

async function exportAtlasBackup() {
    const backupDir = path.join(__dirname, 'backups', `atlas_export_primary`);

    if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
    }

    console.log(`=======================================================`);
    console.log(` Starting Lossless EJSON MongoDB Atlas Backup`);
    console.log(` Target Directory: ${backupDir}`);
    console.log(`=======================================================\n`);

    let client;
    let retries = 5;

    while (retries > 0) {
        try {
            client = new MongoClient(MONGODB_URI, {
                serverSelectionTimeoutMS: 30000,
                connectTimeoutMS: 30000,
                socketTimeoutMS: 45000,
            });
            await client.connect();
            console.log(` Connected to MongoDB Atlas successfully.`);
            break;
        } catch (err) {
            retries--;
            console.warn(` Connection attempt failed (${err.message}). Retries remaining: ${retries}`);
            if (retries === 0) throw err;
            await new Promise(res => setTimeout(res, 3000));
        }
    }

    try {
        const db = client.db(DB_NAME);
        const collections = await db.listCollections().toArray();

        const summary = [];
        let totalDocsAll = 0;

        for (const col of collections) {
            const colName = col.name;
            const filePath = path.join(backupDir, `${colName}.json`);

            // If file exists and has content, we can inspect or re-download if needed
            let docs = [];
            let colRetries = 3;

            while (colRetries > 0) {
                try {
                    docs = await db.collection(colName).find({}).toArray();
                    break;
                } catch (colErr) {
                    colRetries--;
                    console.warn(` Failed fetching ${colName} (${colErr.message}). Retrying...`);
                    if (colRetries === 0) throw colErr;
                    await new Promise(res => setTimeout(res, 2000));
                }
            }

            const count = docs.length;
            const ejsonData = ejsonSerializer ? ejsonSerializer.stringify(docs, null, 2, { relaxed: false }) : JSON.stringify(docs, null, 2);
            fs.writeFileSync(filePath, ejsonData, 'utf8');

            summary.push({ collection: colName, count, file: `${colName}.json` });
            totalDocsAll += count;

            console.log(` [BACKUP] Collection: ${colName.padEnd(22)} | Documents: ${String(count).padStart(6)} | File: ${colName}.json`);
        }

        const summaryPath = path.join(backupDir, '_backup_summary.json');
        fs.writeFileSync(summaryPath, JSON.stringify({
            timestamp: new Date().toISOString(),
            database: DB_NAME,
            totalCollections: collections.length,
            totalDocuments: totalDocsAll,
            collections: summary
        }, null, 2), 'utf8');

        console.log(`\n=======================================================`);
        console.log(` EJSON MongoDB Atlas Backup Completed Successfully!`);
        console.log(` Total Collections: ${collections.length}`);
        console.log(` Total Documents:   ${totalDocsAll}`);
        console.log(` Summary File:       ${summaryPath}`);
        console.log(`=======================================================\n`);

        return { backupDir, summary };
    } finally {
        if (client) await client.close();
    }
}

exportAtlasBackup().catch((err) => {
    console.error("Backup failed:", err);
    process.exit(1);
});
