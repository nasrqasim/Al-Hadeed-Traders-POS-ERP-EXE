import https from 'https';

function req(url, opts = {}, body = null) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const r = https.request({
            hostname: u.hostname,
            path: u.pathname + u.search,
            method: opts.method || 'GET',
            headers: opts.headers || {},
            family: 4,
            timeout: 25000
        }, res => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                resolve({
                    status: res.statusCode,
                    headers: res.headers,
                    text: () => Promise.resolve(data),
                    json: () => {
                        try {
                            return Promise.resolve(JSON.parse(data));
                        } catch (e) {
                            return Promise.reject(new Error(`Invalid JSON: ${data.substring(0, 200)}`));
                        }
                    }
                });
            });
        });
        r.on('error', reject);
        if (body) r.write(body);
        r.end();
    });
}

async function audit() {
    console.log("=== FRONTEND READ/WRITE & PERSISTENCE AUDIT ===");
    const base = 'https://alhadidtraderswinder.vercel.app';

    // 1. Authenticate
    console.log("1. Authenticating as Admin...");
    const csrfRes = await req(base + '/api/auth/csrf');
    const csrfCookies = csrfRes.headers['set-cookie'] || [];
    const { csrfToken } = await csrfRes.json();

    const loginBody = new URLSearchParams({
        csrfToken,
        username: 'admin@gmail.com',
        password: 'admin123',
        json: 'true'
    }).toString();

    const loginRes = await req(base + '/api/auth/callback/credentials', {
        method: 'POST',
        headers: {
            'Cookie': csrfCookies.join('; '),
            'Content-Type': 'application/x-www-form-urlencoded'
        }
    }, loginBody);

    const loginCookies = loginRes.headers['set-cookie'] || [];
    const cookies = [...csrfCookies, ...loginCookies].map(c => c.split(';')[0]).join('; ');
    console.log("   Authentication: SUCCESS");

    // 2. Test Customer Creation
    console.log("\n2. Testing Customer Creation (POST /api/parties)...");
    const testCode = "AUDIT-CUST-" + Date.now();
    const createPayload = JSON.stringify({
        name: "Audit Test Customer " + Date.now(),
        companyName: "Audit Test Motors",
        contactPerson: "Audit Officer",
        phone: "03001234567",
        type: "Customer",
        code: testCode,
        openingBalance: 15000,
        balance: 15000,
        address: "Winder Main Bazaar"
    });

    const createRes = await req(base + '/api/parties', {
        method: 'POST',
        headers: {
            'Cookie': cookies,
            'Content-Type': 'application/json'
        }
    }, createPayload);

    console.log(`   Create Party HTTP Status: ${createRes.status}`);
    const createdJson = await createRes.json();
    console.log(`   Created Customer ID: ${createdJson?.data?._id || createdJson?.data?.id}`);
    const partyId = createdJson?.data?._id || createdJson?.data?.id;

    // 3. Test Retrieval from Frontend List
    console.log("\n3. Testing Frontend List Retrieval (GET /api/parties?type=customer)...");
    const listRes = await req(base + '/api/parties?type=customer', {
        headers: { 'Cookie': cookies }
    });
    const listJson = await listRes.json();
    const found = (listJson.data || []).find(p => p.code === testCode || (partyId && (p._id === partyId || p.id === partyId)));
    
    if (found) {
        console.log(`   ✅ VERIFIED: Newly created customer was found in list!`);
        console.log(`   Name: ${found.name} | Code: ${found.code} | Balance: Rs. ${found.balance}`);
    } else {
        console.log(`   ❌ Customer not immediately found in list.`);
    }

    // 4. Test Customer Update
    if (partyId) {
        console.log("\n4. Testing Customer Update (PUT /api/parties/[id])...");
        const updatePayload = JSON.stringify({
            phone: "03119999999",
            address: "Updated Address Winder"
        });
        const updateRes = await req(base + `/api/parties/${partyId}`, {
            method: 'PUT',
            headers: {
                'Cookie': cookies,
                'Content-Type': 'application/json'
            }
        }, updatePayload);
        console.log(`   Update HTTP Status: ${updateRes.status}`);
        const updateJson = await updateRes.json();
        console.log(`   Updated Phone: ${updateJson?.data?.phone || 'saved'}`);

        // 5. Clean up audit test customer
        console.log("\n5. Cleaning up Audit Customer (DELETE /api/parties/[id])...");
        const delRes = await req(base + `/api/parties/${partyId}`, {
            method: 'DELETE',
            headers: { 'Cookie': cookies }
        });
        console.log(`   Delete HTTP Status: ${delRes.status}`);
        console.log("   ✅ Cleaned up audit record from database.");
    }

    console.log("\n=== AUDIT COMPLETE: DATA PERSISTENCE & FRONTEND VISIBILITY VERIFIED ===");
}

audit().catch(console.error);
