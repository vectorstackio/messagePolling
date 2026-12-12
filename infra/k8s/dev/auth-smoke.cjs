const { createHmac } = require('node:crypto')
const mongoose = require('mongoose')

const databaseName = 'messaging_dev'
const tutorId = 'T001'
const roomId = 'T001__P001'

async function main() {
  if (process.env.MONGODB_DB_NAME !== databaseName) {
    throw new Error('Unexpected database configuration')
  }

  const now = new Date()
  const issuedAt = Math.floor(now.getTime() / 1000)
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const header = encode({ alg: 'HS256', typ: 'JWT' })
  const payload = encode({ id: tutorId, iat: issuedAt, exp: issuedAt + 600 })
  const signature = createHmac('sha256', process.env.JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url')
  const token = `${header}.${payload}.${signature}`

  await mongoose.connect(process.env.MONGODB_URI, { dbName: databaseName })

  try {
    const db = mongoose.connection.db
    if (db.databaseName !== databaseName) {
      throw new Error('Unexpected connected database')
    }

    await db.collection('placements').updateOne(
      { Id: 'PL001' },
      { $set: {
        Tutor__c: tutorId,
        Teacher_Tutor_And_Pupil_Access_Active__c: true,
      } },
      { upsert: true }
    )

    await db.collection('pupilplacements').updateOne(
      { Id: 'PP001' },
      { $set: { Placement__c: 'PL001', Pupil__c: 'P001' } },
      { upsert: true }
    )

    await db.collection('apisessions').updateOne(
      { 'user.Id': tutorId },
      { $set: {
        token,
        type: 'Tutor',
        user: {
          Id: tutorId,
          firstName: 'Test',
          lastName: 'Tutor',
          active: true,
        },
        authData: [],
        createdAt: now,
        updatedAt: now,
      } },
      { upsert: true }
    )
  } finally {
    await mongoose.disconnect()
  }

  const baseUrl = 'http://messaging-api/api/v01'
  const headers = { Authorization: `Bearer ${token}` }

  const upsert = await fetch(`${baseUrl}/rooms`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify([{ id: roomId, type: 'private' }]),
    signal: AbortSignal.timeout(15000),
  })

  console.log(`POST /rooms HTTP ${upsert.status}`)
  await upsert.body?.cancel()
  if (upsert.status !== 200) throw new Error('Room initialisation failed')

  const query = new URLSearchParams({
    roomIds: roomId,
    since: new Date(Date.now() - 60000).toISOString(),
  })
  const poll = await fetch(`${baseUrl}/messages/recent?${query}`, {
    headers,
    signal: AbortSignal.timeout(15000),
  })

  console.log(`GET /messages/recent HTTP ${poll.status}`)
  await poll.body?.cancel()
  if (poll.status !== 200) throw new Error('Message poll failed')
}

main().catch(error => {
  console.error(`Smoke test failed (${error.name})`)
  process.exitCode = 1
})
