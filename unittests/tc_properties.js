"use strict";
/*
  Copyright (c) IBM Corporation 2025, 2026

  Licensed under the Apache License, Version 2.0 (the "License");
  you may not use this file except in compliance with the License.
  You may obtain a copy of the License at

  http://www.apache.org/licenses/LICENSE-2.0

  Unless required by applicable law or agreed to in writing, software
  distributed under the License is distributed on an "AS IS" BASIS,
  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
  See the License for the specific language governing permissions and
  limitations under the License.
*/

/*
  Unit tests for SetMp, InqMp, and DltMp verbs (message property operations).
  Exercises both success and error paths in src/mqmpo.cc and lib/mqi.js.
*/

const { test } = require("node:test");
const assert   = require("node:assert/strict");

const {
  mq, MQC,
  QMGR,
  connx, disc,
  crtMh, dltMh,
} = require("./common");

function setMp(hConn, mh, name, value, smpo, pd) {
  return new Promise((resolve, reject) => {
    mq.SetMp(
      hConn,
      mh,
      smpo || new mq.MQSMPO(),
      name,
      pd || new mq.MQPD(),
      value,
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}

function inqMp(hConn, mh, name, impo, pd, valueBuffer) {
  return new Promise((resolve, reject) => {
    mq.InqMp(
      hConn,
      mh,
      impo || new mq.MQIMPO(),
      pd || new mq.MQPD(),
      name,
      valueBuffer,
      (err, returnedName, val, len, type) => {
        if (err) reject(err);
        else resolve({ returnedName, val, len, type });
      }
    );
  });
}

function dltMp(hConn, mh, name, dmpo) {
  return new Promise((resolve, reject) => {
    mq.DltMp(
      hConn,
      mh,
      dmpo || new mq.MQDMPO(),
      name,
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}

// ---------------------------------------------------------------------------
// SetMp & InqMp: Supported data types (success path)
// ---------------------------------------------------------------------------
test("Properties: SetMp and InqMp for all supported types", async () => {
  let hConn, mh = null;
  try {
    hConn = await connx(QMGR);
    mh = await crtMh(hConn);

    const smpo = new mq.MQSMPO();
    const pd   = new mq.MQPD();
    const impo = new mq.MQIMPO();
    impo.Options = MQC.MQIMPO_CONVERT_VALUE | MQC.MQIMPO_INQ_FIRST;

    // String property
    await setMp(hConn, mh, "PROP.STR", "test-string-value", smpo, pd);
    const strRes = await inqMp(hConn, mh, "PROP.STR", impo, pd);
    assert.strictEqual(strRes.val, "test-string-value");
    assert.strictEqual(strRes.type, MQC.MQTYPE_STRING);

    // Number / Int32 property
    await setMp(hConn, mh, "PROP.INT", 123456, smpo, pd);
    const intRes = await inqMp(hConn, mh, "PROP.INT", impo, pd);
    assert.strictEqual(intRes.val, 123456);
    assert.strictEqual(intRes.type, MQC.MQTYPE_INT32);

    // BigInt / Int64 property, including values outside the Int32 range
    for (const big of [9007199254740993n, -9007199254740993n, 0n, 9223372036854775807n, -9223372036854775808n]) {
      await setMp(hConn, mh, "PROP.INT64", big, smpo, pd);
      const int64Res = await inqMp(hConn, mh, "PROP.INT64", impo, pd);
      assert.strictEqual(int64Res.val, big);
      assert.strictEqual(int64Res.type, MQC.MQTYPE_INT64);
    }

    // Boolean property (true and false)
    await setMp(hConn, mh, "PROP.BOOL.TRUE", true, smpo, pd);
    const boolTrueRes = await inqMp(hConn, mh, "PROP.BOOL.TRUE", impo, pd);
    assert.strictEqual(boolTrueRes.val, true);
    assert.strictEqual(boolTrueRes.type, MQC.MQTYPE_BOOLEAN);

    await setMp(hConn, mh, "PROP.BOOL.FALSE", false, smpo, pd);
    const boolFalseRes = await inqMp(hConn, mh, "PROP.BOOL.FALSE", impo, pd);
    assert.strictEqual(boolFalseRes.val, false);
    assert.strictEqual(boolFalseRes.type, MQC.MQTYPE_BOOLEAN);

    // Buffer / Byte String property
    const rawBytes = Buffer.from([0xDE, 0xAD, 0xBE, 0xEF]);
    await setMp(hConn, mh, "PROP.BYTES", rawBytes, smpo, pd);
    const byteBuf = Buffer.alloc(32);
    const bytesRes = await inqMp(hConn, mh, "PROP.BYTES", impo, pd, byteBuf);
    assert.strictEqual(bytesRes.len, 4);
    assert.strictEqual(bytesRes.type, MQC.MQTYPE_BYTE_STRING);
    assert.deepStrictEqual(bytesRes.val.subarray(0, 4), rawBytes);

    // Null property
    await setMp(hConn, mh, "PROP.NULL", null, smpo, pd);
    const nullRes = await inqMp(hConn, mh, "PROP.NULL", impo, pd);
    assert.strictEqual(nullRes.val, null);
    assert.strictEqual(nullRes.type, MQC.MQTYPE_NULL);
  } finally {
    if (mh)   await dltMh(hConn, mh).catch(() => {});
    if (hConn) await disc(hConn).catch(() => {});
  }
});

// ---------------------------------------------------------------------------
// SetMp: Error paths
// ---------------------------------------------------------------------------
test("SetMp: BigInt outside signed 64-bit range is rejected", async () => {
  let hConn, mh = null;
  try {
    hConn = await connx(QMGR);
    mh = await crtMh(hConn);

    await assert.rejects(
      async () => {
        await setMp(hConn, mh, "PROP.INT64.BIG", 9223372036854775808n);
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_PROP_NUMBER_FORMAT_ERROR);
        return true;
      }
    );
  } finally {
    if (mh)   await dltMh(hConn, mh).catch(() => {});
    if (hConn) await disc(hConn).catch(() => {});
  }
});

test("SetMp: Unsupported value type returns MQRC_PROPERTY_TYPE_ERROR", async () => {
  let hConn, mh = null;
  try {
    hConn = await connx(QMGR);
    mh = await crtMh(hConn);

    // Passing an object as value should trigger MQRC_PROPERTY_TYPE_ERROR in C++ layer
    await assert.rejects(
      async () => {
        await setMp(hConn, mh, "PROP.BADTYPE", { unsupported: true });
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_PROPERTY_TYPE_ERROR);
        return true;
      }
    );

    // Synchronous call without callback should throw MQError
    assert.throws(
      () => {
        mq.SetMp(hConn, mh, new mq.MQSMPO(), "PROP.BADTYPE2", new mq.MQPD(), [1, 2, 3]);
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_PROPERTY_TYPE_ERROR);
        return true;
      }
    );
  } finally {
    if (mh)   await dltMh(hConn, mh).catch(() => {});
    if (hConn) await disc(hConn).catch(() => {});
  }
});

test("SetMp: Invalid message handle returns MQRC_HMSG_ERROR", async () => {
  let hConn, mh = null;
  try {
    hConn = await connx(QMGR);
    mh = await crtMh(hConn);
    await dltMh(hConn, mh); // Delete handle to make it invalid

    await assert.rejects(
      async () => {
        await setMp(hConn, mh, "PROP.TEST", "val");
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_HMSG_ERROR);
        return true;
      }
    );
    mh = null;
  } finally {
    if (mh)   await dltMh(hConn, mh).catch(() => {});
    if (hConn) await disc(hConn).catch(() => {});
  }
});

test("SetMp: Invalid property name returns MQRC_PROPERTY_NAME_ERROR", async () => {
  let hConn, mh = null;
  try {
    hConn = await connx(QMGR);
    mh = await crtMh(hConn);

    // Empty string property name is invalid in MQ
    await assert.rejects(
      async () => {
        await setMp(hConn, mh, "", "val");
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.ok(
          err.mqrc === MQC.MQRC_PROPERTY_NAME_ERROR ||
          err.mqrc === MQC.MQRC_PROPERTY_NAME_LENGTH_ERR,
          `Expected MQRC_PROPERTY_NAME_ERROR (${MQC.MQRC_PROPERTY_NAME_ERROR}) or MQRC_PROPERTY_NAME_LENGTH_ERR (${MQC.MQRC_PROPERTY_NAME_LENGTH_ERR}), got ${err.mqrc}`
        );
        return true;
      }
    );
  } finally {
    if (mh)   await dltMh(hConn, mh).catch(() => {});
    if (hConn) await disc(hConn).catch(() => {});
  }
});

// ---------------------------------------------------------------------------
// InqMp: Error paths
// ---------------------------------------------------------------------------
test("InqMp: Non-existent property returns MQRC_PROPERTY_NOT_AVAILABLE", async () => {
  let hConn, mh = null;
  try {
    hConn = await connx(QMGR);
    mh = await crtMh(hConn);

    const impo = new mq.MQIMPO();
    impo.Options = MQC.MQIMPO_CONVERT_VALUE | MQC.MQIMPO_INQ_FIRST;

    // Inquire for a property that was never set
    await assert.rejects(
      async () => {
        await inqMp(hConn, mh, "DOES.NOT.EXIST", impo);
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_PROPERTY_NOT_AVAILABLE);
        return true;
      }
    );


    /* This is an invalid test as there's no callback function which is required by the API
    assert.throws(
      () => {
        mq.InqMp(hConn, mh, impo, new mq.MQPD(), "DOES.NOT.EXIST", Buffer.alloc(64));
      },
      (err) => {
        console.log("InqMp returned: ", err)
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_PROPERTY_NOT_AVAILABLE);
        return true;
      }

    );
    */
  } finally {
    if (mh)   await dltMh(hConn, mh).catch(() => {});
    if (hConn) await disc(hConn).catch(() => {});
  }
});

test("InqMp: Invalid message handle returns MQRC_HMSG_ERROR", async () => {
  let hConn, mh = null;
  try {
    hConn = await connx(QMGR);
    mh = await crtMh(hConn);
    await dltMh(hConn, mh);

    const impo = new mq.MQIMPO();
    await assert.rejects(
      async () => {
        await inqMp(hConn, mh, "PROP.TEST", impo);
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_HMSG_ERROR);
        return true;
      }
    );
    mh = null;
  } finally {
    if (mh)   await dltMh(hConn, mh).catch(() => {});
    if (hConn) await disc(hConn).catch(() => {});
  }
});

test("InqMp: Buffer too small returns MQRC_PROPERTY_VALUE_TOO_BIG", async () => {
  let hConn, mh = null;
  try {
    hConn = await connx(QMGR);
    mh = await crtMh(hConn);

    const longString = "A".repeat(500);
    await setMp(hConn, mh, "PROP.LONG", longString);

    const impo = new mq.MQIMPO();
    impo.Options = MQC.MQIMPO_CONVERT_VALUE | MQC.MQIMPO_INQ_FIRST;

    // Buffer of only 10 bytes is too small for 500 byte string
    const tinyBuf = Buffer.alloc(10);
    await assert.rejects(
      async () => {
        await inqMp(hConn, mh, "PROP.LONG", impo, new mq.MQPD(), tinyBuf);
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_PROPERTY_VALUE_TOO_BIG);
        return true;
      }
    );
  } finally {
    if (mh)   await dltMh(hConn, mh).catch(() => {});
    if (hConn) await disc(hConn).catch(() => {});
  }
});

test("InqMp: Property iteration with MQIMPO_INQ_NEXT exhausts with MQRC_PROPERTY_NOT_AVAILABLE", async () => {
  let hConn, mh = null;
  try {
    hConn = await connx(QMGR);
    mh = await crtMh(hConn);

    await setMp(hConn, mh, "PROP.ITEM.1", "first");
    await setMp(hConn, mh, "PROP.ITEM.2", "second");

    const impo = new mq.MQIMPO();
    impo.Options = MQC.MQIMPO_CONVERT_VALUE | MQC.MQIMPO_INQ_FIRST;

    const names = [];
    const firstRes = await inqMp(hConn, mh, "%", impo);
    names.push(firstRes.returnedName);

    impo.Options = MQC.MQIMPO_CONVERT_VALUE | MQC.MQIMPO_INQ_NEXT;
    const secondRes = await inqMp(hConn, mh, "%", impo);
    names.push(secondRes.returnedName);

    assert.strictEqual(names.length, 2);

    // Third call should fail with MQRC_PROPERTY_NOT_AVAILABLE (exercising error cleanup in InqMp)
    await assert.rejects(
      async () => {
        await inqMp(hConn, mh, "%", impo);
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_PROPERTY_NOT_AVAILABLE);
        return true;
      }
    );
  } finally {
    if (mh)   await dltMh(hConn, mh).catch(() => {});
    if (hConn) await disc(hConn).catch(() => {});
  }
});

// ---------------------------------------------------------------------------
// DltMp: Success and error paths
// ---------------------------------------------------------------------------
test("DltMp: Delete property success and delete non-existent property error", async () => {
  let hConn, mh = null;
  try {
    hConn = await connx(QMGR);
    mh = await crtMh(hConn);

    await setMp(hConn, mh, "PROP.TO.DELETE", "temp-value");

    // Verify it exists
    const impo = new mq.MQIMPO();
    impo.Options = MQC.MQIMPO_CONVERT_VALUE | MQC.MQIMPO_INQ_FIRST;
    const res = await inqMp(hConn, mh, "PROP.TO.DELETE", impo);
    assert.strictEqual(res.val, "temp-value");

    // Delete it
    await dltMp(hConn, mh, "PROP.TO.DELETE");

    // Inquiring now should fail with MQRC_PROPERTY_NOT_AVAILABLE
    await assert.rejects(
      async () => {
        await inqMp(hConn, mh, "PROP.TO.DELETE", impo);
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_PROPERTY_NOT_AVAILABLE);
        return true;
      }
    );

    // Deleting it again should fail with MQRC_PROPERTY_NOT_AVAILABLE
    await assert.rejects(
      async () => {
        await dltMp(hConn, mh, "PROP.TO.DELETE");
      },
      (err) => {
        assert.ok(err instanceof mq.MQError, "Expected MQError");
        assert.strictEqual(err.mqrc, MQC.MQRC_PROPERTY_NOT_AVAILABLE);
        return true;
      }
    );
  } finally {
    if (mh)   await dltMh(hConn, mh).catch(() => {});
    if (hConn) await disc(hConn).catch(() => {});
  }
});
