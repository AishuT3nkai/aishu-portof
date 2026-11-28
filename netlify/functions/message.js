"use strict";

const { handleMessage } = require("../../lib/message-core");

exports.handler = async (event) => {
  const result = await handleMessage({
    method: event.httpMethod,
    headers: event.headers || {},
    body: event.body,
    isBase64Encoded: event.isBase64Encoded,
  });

  return {
    statusCode: result.status,
    headers: result.headers,
    body: result.body,
  };
};
