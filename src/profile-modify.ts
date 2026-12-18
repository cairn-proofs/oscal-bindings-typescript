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

/**
 * The modify phase of profile resolution (D9 and D10 of implement-profile-resolution): set-parameter, alter remove and
 * alter add.
 */
import type {
  Catalog,
  Control,
  Modify,
  ModifyAlterAdd,
  ModifyAlterRemove,
  Parameter,
} from "./generated/oscal.ts";
import { childKind, documentOrder, isPlainObject, modelOrder, orderedMembers, type ModelKind } from "./profile-model.ts";
import type { MergeBody } from "./profile-merge.ts";

const copy = <T>(value: T): T => structuredClone(value);

type Bag = Record<string, unknown>;

const asBag = (value: unknown): Bag => value as Bag;
const arrayAt = (object: Bag, key: string): unknown[] => {
  const value = object[key];
  return Array.isArray(value) ? value : [];
};
const setArray = (object: Bag, key: string, value: unknown[]): void => {
  object[key] = value;
};

/** The first param and the first control with each id, in document order (D9). */
function indexesOf(body: MergeBody): {
  firstParam: Map<string, Parameter>;
  firstControl: Map<string, Control>;
} {
  const firstParam = new Map<string, Parameter>();
  const firstControl = new Map<string, Control>();
  for (const { value, kind } of documentOrder(body as Catalog)) {
    if (kind === "param" && typeof value.id === "string" && !firstParam.has(value.id)) {
      firstParam.set(value.id, value as unknown as Parameter);
    }
    if (kind === "control" && typeof value.id === "string" && !firstControl.has(value.id)) {
      firstControl.set(value.id, value as unknown as Control);
    }
  }
  return { firstParam, firstControl };
}

/** Applies one set-parameter to its target (D9). */
function setParameter(target: Parameter, setting: Record<string, unknown>): void {
  const result = asBag(target);
  for (const member of ["class", "depends-on", "label", "usage", "values", "select"] as const) {
    if (Object.hasOwn(setting, member)) result[member] = copy(setting[member]);
  }
  for (const member of ["props", "links", "constraints", "guidelines"] as const) {
    if (!Array.isArray(setting[member])) continue;
    const additions = copy(setting[member] as unknown[]);
    let existing = arrayAt(result, member);
    if (member === "props") {
      for (const prop of additions) {
        const uuid = isPlainObject(prop) && typeof prop.uuid === "string" ? prop.uuid : undefined;
        if (uuid !== undefined) {
          existing = existing.filter(
            (item) => !(isPlainObject(item) && item.uuid === uuid),
          );
        }
      }
    }
    setArray(result, member, [...existing, ...additions]);
  }
}

const DEFAULT_NS = "http://csrc.nist.gov/ns/oscal";
const kindOfArray = (key: string): string | undefined => {
  switch (key) {
    case "params":
      return "param";
    case "props":
      return "prop";
    case "links":
      return "link";
    case "parts":
      return "part";
    case "controls":
      return "control";
    default:
      return undefined;
  }
};

/** Whether an object meets every criterion of a remove (D10). */
function matches(remove: ModifyAlterRemove, object: Bag, kind: string): boolean {
  const criteria = ["by-id", "by-name", "by-class", "by-item-name", "by-ns"] as const;
  if (!criteria.some((criterion) => Object.hasOwn(remove, criterion))) return false;
  if (remove["by-id"] !== undefined && object.id !== remove["by-id"]) return false;
  if (remove["by-name"] !== undefined && object.name !== remove["by-name"]) return false;
  if (remove["by-class"] !== undefined && object.class !== remove["by-class"]) return false;
  if (remove["by-item-name"] !== undefined && kind !== remove["by-item-name"]) return false;
  if (remove["by-ns"] !== undefined) {
    if (kind !== "part" && kind !== "prop") return false;
    const ns = typeof object.ns === "string" ? object.ns : DEFAULT_NS;
    if (ns !== remove["by-ns"]) return false;
  }
  return true;
}

/** Removes the matches from one array, and from the child arrays that the walk enters (D10). */
function removeFromArray(items: unknown[], remove: ModifyAlterRemove, arrayKey: string): unknown[] {
  const result: unknown[] = [];
  const kind = kindOfArray(arrayKey);
  for (const item of items) {
    if (!isPlainObject(item)) {
      result.push(item);
      continue;
    }
    if (kind !== undefined && matches(remove, item, kind)) continue;
    if (kind === "param" || kind === "part") {
      for (const childKey of ["props", "links", "parts"] as const) {
        if (Array.isArray(item[childKey])) item[childKey] = removeFromArray(item[childKey], remove, childKey);
      }
    }
    result.push(item);
  }
  return result;
}

function removeFrom(control: Control, remove: ModifyAlterRemove): void {
  const record = asBag(control);
  for (const key of ["params", "props", "links", "parts"] as const) {
    if (!Array.isArray(record[key])) continue;
    record[key] = removeFromArray(record[key], remove, key);
  }
}

interface Found {
  readonly value: Bag;
  readonly parent: Bag;
  readonly key: string;
}

/**
 * The first object with `id` in document order inside `control`, and the array that holds it. The control itself is
 * not a target (D10).
 */
function findInControl(control: Control, id: string): Found | undefined {
  const search = (parent: Bag, kind: ModelKind | undefined): Found | undefined => {
    const members = kind === undefined ? Object.keys(parent) : orderedMembers(kind, parent);
    for (const member of members) {
      const value = parent[member];
      if (!Array.isArray(value)) continue;
      for (const item of value) {
        if (!isPlainObject(item)) continue;
        if (item.id === id) return { value: item, parent, key: member };
        const found = search(item, childKind(member));
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };
  return search(asBag(control), "control");
}

const CONTENT_KEYS = ["params", "props", "links", "parts"] as const;
type ContentKey = (typeof CONTENT_KEYS)[number];

const pluralOf = (kind: string): string | undefined => {
  switch (kind) {
    case "param":
      return "params";
    case "prop":
      return "props";
    case "link":
      return "links";
    case "part":
      return "parts";
    case "control":
      return "controls";
    default:
      return undefined;
  }
};

function addContents(add: ModifyAlterAdd): Partial<Record<ContentKey, unknown[]>> {
  const record = add as unknown as Record<string, unknown>;
  const contents: Partial<Record<ContentKey, unknown[]>> = {};
  for (const key of CONTENT_KEYS) {
    if (Array.isArray(record[key])) contents[key] = copy(record[key] as unknown[]);
  }
  return contents;
}

function setTitle(target: Bag, add: ModifyAlterAdd): void {
  if (typeof add.title === "string") target.title = copy(add.title);
}

/**
 * Adds contents before or after a target in its parent, and the other content arrays at the parent (D10). The `title`
 * of the add changes nothing, because it names the target and not its parent (PRR-052).
 */
function addBeside(found: Found, add: ModifyAlterAdd): void {
  const contents = addContents(add);
  const targetKind = kindOfArray(found.key);
  const ownKey = targetKind === undefined ? undefined : pluralOf(targetKind);
  const parentArray = arrayAt(found.parent, found.key);
  const index = parentArray.indexOf(found.value);
  if (index === -1) return;
  if (ownKey !== undefined && contents[ownKey as ContentKey] !== undefined) {
    const items = contents[ownKey as ContentKey]!;
    parentArray.splice(add.position === "before" ? index : index + 1, 0, ...items);
  }
  for (const key of CONTENT_KEYS) {
    if (key === ownKey || contents[key] === undefined) continue;
    const existing = arrayAt(found.parent, key);
    setArray(found.parent, key, add.position === "before" ? [...contents[key]!, ...existing] : [...existing, ...contents[key]!]);
  }
}

/**
 * Adds contents inside a target (D10). The `title` of the add replaces the `title` of the target only when the model of
 * the target has a `title` (a part or a nested control). For a param, a prop or a link the `title` is ignored (PRR-052).
 */
function addInside(found: Found, add: ModifyAlterAdd): void {
  const contents = addContents(add);
  const target = found.value;
  for (const key of CONTENT_KEYS) {
    if (contents[key] === undefined) continue;
    const existing = arrayAt(target, key);
    setArray(target, key, add.position === "starting" ? [...contents[key]!, ...existing] : [...existing, ...contents[key]!]);
  }
  const kind = childKind(found.key);
  if (kind !== undefined && modelOrder[kind].includes("title")) setTitle(target, add);
}

/** Adds contents to the control when there is no by-id (D10). */
function addToControl(control: Control, add: ModifyAlterAdd): void {
  const contents = addContents(add);
  const record = asBag(control);
  for (const key of CONTENT_KEYS) {
    if (contents[key] === undefined) continue;
    const existing = arrayAt(record, key);
    setArray(
      record,
      key,
      add.position === "starting" || add.position === "before"
        ? [...contents[key]!, ...existing]
        : [...existing, ...contents[key]!],
    );
  }
  setTitle(record, add);
}

function applyAdd(control: Control, add: ModifyAlterAdd): void {
  if (typeof add["by-id"] !== "string") {
    addToControl(control, add);
    return;
  }
  const found = findInControl(control, add["by-id"]);
  if (found === undefined) return;
  if (add.position === "before" || add.position === "after") addBeside(found, add);
  else addInside(found, add);
}

/**
 * Applies the modify member of the profile to the merged body (D9, D10).
 */
export function modify(body: MergeBody, profileModify: Modify | undefined): MergeBody {
  if (!isPlainObject(profileModify)) return body;
  const { firstParam, firstControl } = indexesOf(body);
  const modifyRecord = profileModify as unknown as Record<string, unknown>;

  const settings = Array.isArray(modifyRecord["set-parameters"])
    ? (modifyRecord["set-parameters"] as unknown[])
    : [];
  for (const setting of settings) {
    if (!isPlainObject(setting) || typeof setting["param-id"] !== "string") continue;
    const target = firstParam.get(setting["param-id"]);
    if (target !== undefined) setParameter(target, setting);
  }

  const alters = Array.isArray(modifyRecord.alters) ? (modifyRecord.alters as unknown[]) : [];
  for (const alter of alters) {
    if (!isPlainObject(alter) || typeof alter["control-id"] !== "string") continue;
    const target = firstControl.get(alter["control-id"]);
    if (target === undefined) continue;
    if (Array.isArray(alter.removes)) {
      for (const remove of alter.removes) {
        if (isPlainObject(remove)) removeFrom(target, remove as ModifyAlterRemove);
      }
    }
    if (Array.isArray(alter.adds)) {
      for (const add of alter.adds) {
        if (isPlainObject(add)) applyAdd(target, add as ModifyAlterAdd);
      }
    }
  }
  return body;
}