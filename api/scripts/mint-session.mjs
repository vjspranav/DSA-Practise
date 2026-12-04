// Mints a session cookie value for a test user. Run by the owner against a deployed stage:
//   AWS_REGION=ap-south-1 node scripts/mint-session.mjs dev
// Creates USER#smoke-test PROFILE in table dsa-<stage> if missing, prints the cookie value to stdout.
import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import { newSession } from '../src/lib/session.js';

const stage = process.argv[2] || 'dev';
const uid = 'smoke-test';
const ssm = new SSMClient({});
const key = (await ssm.send(new GetParameterCommand({ Name: `/dsa/${stage}/session-key`, WithDecryption: true }))).Parameter.Value;
const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));
try {
  await doc.send(new PutCommand({
    TableName: `dsa-${stage}`,
    Item: { pk: `USER#${uid}`, sk: 'PROFILE', name: 'Smoke Test', avatar: '', providers: [], identities: [], onboarded: false, createdAt: Date.now() },
    ConditionExpression: 'attribute_not_exists(pk)',
  }));
} catch (e) {
  if (e.name !== 'ConditionalCheckFailedException') throw e;
}
console.log(newSession(uid, key, Math.floor(Date.now() / 1000)));
