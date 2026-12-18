// Copyright 2026 Always August, LLC
// SPDX-License-Identifier: Apache-2.0
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import assert from "node:assert/strict";
import { test } from "node:test";
import { uuidV5 } from "../src/uuid.ts";

test("RFC 9562: the UUID version 5 of www.example.com in the DNS namespace", () => {
  assert.equal(uuidV5("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "www.example.com"), "2ed6657d-e927-568b-95e1-2665a8aea6a2");
});

test("the namespace of docs/resolved-catalog-uuid.md is the UUID version 5 of its URL in the URL namespace", () => {
  assert.equal(
    uuidV5("6ba7b811-9dad-11d1-80b4-00c04fd430c8", "https://oscalregistry.org/ns/oscal/resolved-catalog"),
    "97163b2a-fc30-5474-beff-01068438979c",
  );
});
