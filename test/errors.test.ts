import assert from "node:assert/strict";
import { test } from "node:test";
import {
  IntegrityError,
  NotFoundError,
  OscalError,
  ParseError,
  ReferenceResolutionError,
  ResolutionError,
} from "../src/v1/index.ts";
/** One row for each new class: the requirement, the corpus category and the class. */
const classes = [
  { requirement: "ERR-014", category: "reference-error", ErrorClass: ReferenceResolutionError },
  { requirement: "ERR-015", category: "integrity-error", ErrorClass: IntegrityError },
  { requirement: "ERR-016", category: "resolution-error", ErrorClass: ResolutionError },
] as const;
for (const { requirement, category, ErrorClass } of classes) {
  test(`${requirement}: ${ErrorClass.name} is in the ${category} category and in no other`, () => {
    const error = new ErrorClass("the message");
    assert.equal(error.category, category);
    assert.ok(error instanceof OscalError);
    assert.ok(error instanceof ErrorClass);
    assert.ok(!(error instanceof ParseError));
    assert.ok(!(error instanceof NotFoundError));
    for (const other of classes) {
      if (other.ErrorClass !== ErrorClass) assert.ok(!(error instanceof other.ErrorClass));
    }
    assert.equal(error.name, ErrorClass.name);
    assert.equal(error.message, "the message");
  });
}
