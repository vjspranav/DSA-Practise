import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
  QueryCommand,
  BatchWriteCommand,
} from '@aws-sdk/lib-dynamodb';

const isCondFail = (e) => e && e.name === 'ConditionalCheckFailedException';

// Thin wrapper over one table with keys pk and sk. All routes use only this interface, so tests inject a fake.
export function createDb({ table, client } = {}) {
  const doc = client || DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });

  return {
    async get(pk, sk) {
      const r = await doc.send(new GetCommand({ TableName: table, Key: { pk, sk } }));
      return r.Item || null;
    },

    async put(item) {
      await doc.send(new PutCommand({ TableName: table, Item: item }));
    },

    // true if written, false if the key already existed.
    async putIfAbsent(item) {
      try {
        await doc.send(
          new PutCommand({ TableName: table, Item: item, ConditionExpression: 'attribute_not_exists(pk)' }),
        );
        return true;
      } catch (e) {
        if (isCondFail(e)) return false;
        throw e;
      }
    },

    // Compare-and-set on the item's rev. baseRev 0 means "must not exist yet". true if written.
    async casPut(item, baseRev) {
      const input = { TableName: table, Item: item };
      if (baseRev === 0) {
        input.ConditionExpression = 'attribute_not_exists(pk)';
      } else {
        input.ConditionExpression = '#rev = :base';
        input.ExpressionAttributeNames = { '#rev': 'rev' };
        input.ExpressionAttributeValues = { ':base': baseRev };
      }
      try {
        await doc.send(new PutCommand(input));
        return true;
      } catch (e) {
        if (isCondFail(e)) return false;
        throw e;
      }
    },

    // Sets fields on an existing item. Returns false if the item does not exist.
    async patch(pk, sk, fields) {
      const names = {};
      const values = {};
      const sets = Object.entries(fields).map(([k, v], i) => {
        names[`#f${i}`] = k;
        values[`:v${i}`] = v;
        return `#f${i} = :v${i}`;
      });
      try {
        await doc.send(
          new UpdateCommand({
            TableName: table,
            Key: { pk, sk },
            UpdateExpression: `SET ${sets.join(', ')}`,
            ConditionExpression: 'attribute_exists(pk)',
            ExpressionAttributeNames: names,
            ExpressionAttributeValues: values,
          }),
        );
        return true;
      } catch (e) {
        if (isCondFail(e)) return false;
        throw e;
      }
    },

    // Atomic counter with an expiry (epoch seconds, the table's TTL attribute). Returns the new count.
    async incr(pk, sk, ttl) {
      const r = await doc.send(
        new UpdateCommand({
          TableName: table,
          Key: { pk, sk },
          UpdateExpression: 'SET #ttl = :ttl ADD #n :one',
          ExpressionAttributeNames: { '#ttl': 'ttl', '#n': 'n' },
          ExpressionAttributeValues: { ':ttl': ttl, ':one': 1 },
          ReturnValues: 'UPDATED_NEW',
        }),
      );
      return r.Attributes.n;
    },

    // All items under pk, optionally sk-prefixed. keysOnly returns just pk and sk.
    async query(pk, { skPrefix, projection } = {}) {
      const out = [];
      let start;
      do {
        const names = { '#pk': 'pk' };
        const values = { ':pk': pk };
        let cond = '#pk = :pk';
        if (skPrefix) {
          names['#sk'] = 'sk';
          values[':p'] = skPrefix;
          cond += ' AND begins_with(#sk, :p)';
        }
        const input = {
          TableName: table,
          KeyConditionExpression: cond,
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ExclusiveStartKey: start,
        };
        if (projection) {
          projection.forEach((f, i) => (names[`#r${i}`] = f));
          input.ProjectionExpression = projection.map((_, i) => `#r${i}`).join(', ');
        }
        const r = await doc.send(new QueryCommand(input));
        out.push(...(r.Items || []));
        start = r.LastEvaluatedKey;
      } while (start);
      return out;
    },

    async deleteKeys(keys) {
      for (let i = 0; i < keys.length; i += 25) {
        let pending = keys.slice(i, i + 25).map((k) => ({ DeleteRequest: { Key: { pk: k.pk, sk: k.sk } } }));
        for (let attempt = 0; pending.length && attempt < 6; attempt++) {
          const r = await doc.send(new BatchWriteCommand({ RequestItems: { [table]: pending } }));
          pending = (r.UnprocessedItems && r.UnprocessedItems[table]) || [];
          if (pending.length) await new Promise((res) => setTimeout(res, 50 * 2 ** attempt));
        }
        if (pending.length) throw new Error('could not delete all items');
      }
    },
  };
}
