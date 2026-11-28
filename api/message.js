"use strict";

const { handleMessage } = require("../lib/message-core");

module.exports = async (req, res) => {
  const result = await handleMessage({
    method: req.method,
    headers: req.headers || {},
    body: req.body,
  });

  res.status(result.status);
  for (const [key, value] of Object.entries(result.headers || {})) {
    res.setHeader(key, value);
  }
  res.send(result.body);
};
