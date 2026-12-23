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
 * The merge phase of profile resolution (D8 of implement-profile-resolution): copies, the included forest, the loose
 * parameter pool, and the flat, as-is and custom structuring modes.
 */
import type {
  Catalog,
  CatalogGroup,
  Control,
  InsertControls,
  Merge,
  Parameter,
  ProfileGroup,
} from "./generated/oscal.ts";
import { isPlainObject, keepAlways } from "./profile-model.ts";
import { buildControlIndex, selectControls, type ControlIndex } from "./profile-select.ts";
import type { ImportedCatalog } from "./profile-resolution.ts";

/** The catalog members that the merge phase builds. Final assembly adds `uuid` and `metadata`. */
export interface MergeBody {
  params?: Parameter[];
  controls?: Control[];
  groups?: CatalogGroup[];
}

/** One loose parameter of the pool (D8). */
export interface LooseParam {
  readonly source: Parameter;
  readonly importIndex: number;
  placed: boolean;
}

/** The result of the merge phase. `customParams` holds each parameter of a custom group, by identity (D12). */
export interface MergeResult {
  readonly body: MergeBody;
  readonly customParams: ReadonlySet<Parameter>;
}

interface ForestNode {
  readonly source: Control;
  /** A unique key for this occurrence, so two imports of one control stay two nodes. */
  readonly key: Control;
  readonly importIndex: number;
  readonly children: ForestNode[];
}

interface ImportForest {
  readonly roots: ForestNode[];
  readonly controlSet: ReadonlySet<Control>;
}

interface SourceGroup {
  readonly group: CatalogGroup;
  readonly importIndex: number;
  readonly appears: boolean;
}

const copy = <T>(value: T): T => structuredClone(value);

/** A copy of a control with the children that the merge built (D8). */
function copyControl(source: Control, children: readonly Control[]): Control {
  const result = copy(source) as Control;
  delete result.controls;
  if (children.length > 0) result.controls = [...children];
  return result;
}

/** A copy of a group with the children and controls that the merge built (D8). */
function copyGroup(
  source: CatalogGroup,
  groups: readonly CatalogGroup[],
  controls: readonly Control[],
): CatalogGroup {
  const result = copy(source) as CatalogGroup;
  delete result.groups;
  delete result.controls;
  if (groups.length > 0) (result as { groups?: CatalogGroup[] }).groups = [...groups];
  if (controls.length > 0) (result as { controls?: Control[] }).controls = [...controls];
  return result;
}

/** The loose parameters of each import, in import order and then in document order (PRR-011). */
export function looseParamPool(imports: readonly ImportedCatalog[]): LooseParam[] {
  const pool: LooseParam[] = [];
  const addGroup = (group: CatalogGroup, importIndex: number): void => {
    for (const param of group.params ?? []) pool.push({ source: param, importIndex, placed: false });
    for (const nested of group.groups ?? []) addGroup(nested, importIndex);
  };
  imports.forEach((imported, importIndex) => {
    for (const param of imported.catalog.params ?? []) pool.push({ source: param, importIndex, placed: false });
    for (const group of imported.catalog.groups ?? []) addGroup(group, importIndex);
  });
  return pool;
}

/** The groups of one import in document order, with the `as-is` appearance test (PRR-014). */
function groupsOf(imported: ImportedCatalog, importIndex: number): SourceGroup[] {
  const entries: SourceGroup[] = [];
  const hasIncludedControl = (control: Control): boolean => {
    if (imported.included.has(control)) return true;
    return (control.controls ?? []).some(hasIncludedControl);
  };
  const visit = (group: CatalogGroup): boolean => {
    const entry: { group: CatalogGroup; importIndex: number; appears: boolean } = {
      group,
      importIndex,
      appears: false,
    };
    entries.push(entry);
    const own = keepAlways(group) || (group.controls ?? []).some(hasIncludedControl);
    let result = own;
    for (const nested of group.groups ?? []) {
      if (visit(nested)) result = true;
    }
    entry.appears = result;
    return result;
  };
  for (const group of imported.catalog.groups ?? []) visit(group);
  return entries;
}

/** Builds the included forest of each import, in document order (D8). */
function forestOf(imports: readonly ImportedCatalog[]): ImportForest[] {
  return imports.map((imported, importIndex) => {
    const index = buildControlIndex(imported.catalog);
    const controlSet = new Set(index.controls);
    const nodes = new Map<Control, ForestNode>();
    const roots: ForestNode[] = [];
    for (const control of index.controls) {
      if (!imported.included.has(control)) continue;
      const node: ForestNode = {
        source: control,
        key: { id: control.id, title: control.title } as Control,
        importIndex,
        children: [],
      };
      nodes.set(control, node);
      let parent: Control | CatalogGroup | Catalog | undefined = imported.parents.get(control);
      let parentNode: ForestNode | undefined;
      while (parent !== undefined && controlSet.has(parent as Control)) {
        const ancestor = parent as Control;
        if (imported.included.has(ancestor)) {
          parentNode = nodes.get(ancestor);
          break;
        }
        parent = imported.parents.get(ancestor);
      }
      if (parentNode === undefined) roots.push(node);
      else parentNode.children.push(node);
    }
    return { roots, controlSet };
  });
}

/** A control index over the forest occurrences, not over the source controls. */
function forestIndex(roots: readonly ForestNode[]): {
  index: ControlIndex;
  nodes: ReadonlyMap<Control, ForestNode>;
} {
  const byId = new Map<string, Control[]>();
  const controls: Control[] = [];
  const descendants = new Map<Control, Control[]>();
  const parents = new Map<Control, Control | CatalogGroup | Catalog>();
  const allParents = new Map<Control | CatalogGroup, Control | CatalogGroup | Catalog>();
  const nodes = new Map<Control, ForestNode>();
  const rootParent = { uuid: "", metadata: {} } as Catalog;
  const visit = (node: ForestNode, parent: Control | Catalog): Control[] => {
    const key = node.key;
    nodes.set(key, node);
    controls.push(key);
    parents.set(key, parent);
    allParents.set(key, parent);
    const byIdList = byId.get(key.id) ?? [];
    byIdList.push(key);
    byId.set(key.id, byIdList);
    const children: Control[] = [];
    for (const child of node.children) children.push(...visit(child, key));
    descendants.set(key, children);
    return [key, ...children];
  };
  for (const root of roots) visit(root, rootParent);
  return {
    index: {
      byId,
      controls,
      parents,
      allParents,
      descendants: (control) => descendants.get(control) ?? [],
    },
    nodes,
  };
}

/** The nearest group ancestor of `control`, or undefined when it is top-level. */
function ancestorGroup(
  imported: ImportedCatalog,
  controlSet: ReadonlySet<Control>,
  control: Control,
): CatalogGroup | undefined {
  let parent: Control | CatalogGroup | Catalog | undefined = imported.parents.get(control);
  while (parent !== undefined && controlSet.has(parent as Control)) {
    parent = imported.parents.get(parent as Control);
  }
  return parent !== undefined && parent !== imported.catalog ? (parent as CatalogGroup) : undefined;
}

/** Copies a parameter and marks its pool entry as placed, when the pool holds it. */
function placeParam(
  poolByImport: ReadonlyMap<number, ReadonlyMap<Parameter, LooseParam>>,
  importIndex: number,
  param: Parameter,
): Parameter {
  const entry = poolByImport.get(importIndex)?.get(param);
  if (entry === undefined) return copy(param);
  entry.placed = true;
  return copy(entry.source);
}

/** Copies one forest node and its included descendants. */
function copyForestNode(node: ForestNode): Control {
  return copyControl(node.source, node.children.map(copyForestNode));
}

/** A code-point comparator (PRR-033.04). */
function compareCodePoints(a: string, b: string): number {
  const left = Array.from(a);
  const right = Array.from(b);
  const length = Math.min(left.length, right.length);
  for (let index = 0; index < length; index++) {
    const ac = left[index].codePointAt(0)!;
    const bc = right[index].codePointAt(0)!;
    if (ac !== bc) return ac < bc ? -1 : 1;
  }
  return left.length - right.length;
}

function ordered(controls: Control[], order: string | undefined): Control[] {
  if (order !== "ascending" && order !== "descending") return controls;
  const sorted = [...controls].sort(
    (a, b) => (order === "ascending" ? 1 : -1) * compareCodePoints(a.id, b.id),
  );
  return sorted;
}

/**
 * Merges the included controls of each import (D8).
 *
 * @param imports the import phase result
 * @param profileMerge the `merge` member of the profile
 * @param pool the loose parameter pool in import order
 */
export function merge(
  imports: readonly ImportedCatalog[],
  profileMerge: Merge | undefined,
  pool: LooseParam[],
): MergeResult {
  const forests = forestOf(imports);
  const sourceGroups = imports.flatMap((imported, importIndex) => groupsOf(imported, importIndex));
  // The groups of each import that appear under `as-is`. A set keeps the test of each group in constant time.
  const appearing = imports.map(() => new Set<CatalogGroup>());
  for (const entry of sourceGroups) {
    if (entry.appears) appearing[entry.importIndex].add(entry.group);
  }
  const poolByImport = new Map<number, Map<Parameter, LooseParam>>();
  for (const entry of pool) {
    const forImport = poolByImport.get(entry.importIndex) ?? new Map<Parameter, LooseParam>();
    forImport.set(entry.source, entry);
    poolByImport.set(entry.importIndex, forImport);
  }
  const roots = forests.flatMap((forest) => forest.roots);
  const customParams = new Set<Parameter>();
  const result: MergeBody = {};
  const mergeRecord = isPlainObject(profileMerge) ? (profileMerge as unknown as Record<string, unknown>) : undefined;
  const asIs = mergeRecord?.["as-is"] === true;
  const custom = isPlainObject(mergeRecord?.custom) ? mergeRecord.custom : undefined;

  if (custom !== undefined) {
    // D8.1: the groups that the profile declares are the only groups of the result.
    // PRR-032: each included group with the `id`, in import order and then in document order.
    const sourcesFor = (id: string | undefined): SourceGroup[] => {
      if (id === undefined) return [];
      return sourceGroups.filter((entry) => entry.appears && entry.group.id === id);
    };

    const customGroup = (group: ProfileGroup, parentParams: Set<Parameter>): CatalogGroup => {
      const record = group as unknown as Record<string, unknown>;
      const sources = sourcesFor(typeof record.id === "string" ? record.id : undefined);
      const output = copy(group) as unknown as Record<string, unknown>;
      delete output.groups;
      delete output["insert-controls"];

      // The custom group's own params are copies, and each one is a pruning root (D12).
      const ownParams = Array.isArray(record.params)
        ? (record.params as Parameter[]).map((param) => {
            const paramCopy = copy(param);
            parentParams.add(paramCopy);
            return paramCopy;
          })
        : [];
      const params = [...ownParams];
      for (const source of sources) {
        const sourceGroup = source.group;
        // A later source gives the `title` and the `class` when it has them.
        if (typeof sourceGroup.title === "string") output.title = copy(sourceGroup.title);
        if (typeof sourceGroup.class === "string") output.class = copy(sourceGroup.class);
        for (const param of sourceGroup.params ?? []) {
          const paramCopy = placeParam(poolByImport, source.importIndex, param);
          parentParams.add(paramCopy);
          params.push(paramCopy);
        }
        for (const member of ["props", "links", "parts"] as const) {
          const items = sourceGroup[member];
          if (Array.isArray(items) && items.length > 0) {
            // `output` is a copy, so append in place. A new array for each source takes quadratic time.
            if (!Array.isArray(output[member])) output[member] = [];
            const existing = output[member] as unknown[];
            for (const item of items) existing.push(copy(item));
          }
        }
      }
      if (params.length > 0) output.params = params;

      const groups = Array.isArray(record.groups)
        ? (record.groups as ProfileGroup[]).map((nested) => customGroup(nested, parentParams))
        : [];
      if (groups.length > 0) output.groups = groups;

      const controls: Control[] = [];
      const insertControls = Array.isArray(record["insert-controls"])
        ? (record["insert-controls"] as InsertControls[])
        : [];
      for (const insert of insertControls) controls.push(...insertInto(insert, roots));
      if (controls.length > 0) output.controls = controls;
      return output as unknown as CatalogGroup;
    };

    const topControls: Control[] = [];
    for (const insert of (custom["insert-controls"] as InsertControls[] | undefined) ?? []) {
      topControls.push(...insertInto(insert, roots));
    }
    const groups = ((custom.groups as ProfileGroup[] | undefined) ?? []).map((group) =>
      customGroup(group, customParams),
    );
    if (topControls.length > 0) result.controls = topControls;
    if (groups.length > 0) result.groups = groups;
  } else if (asIs) {
    const rootsByGroup = new Map<number, Map<CatalogGroup, ForestNode[]>>();
    forests.forEach((forest, importIndex) => {
      const byGroup = new Map<CatalogGroup, ForestNode[]>();
      for (const root of forest.roots) {
        const group = ancestorGroup(imports[importIndex], forest.controlSet, root.source);
        if (group === undefined) continue;
        const list = byGroup.get(group) ?? [];
        list.push(root);
        byGroup.set(group, list);
      }
      rootsByGroup.set(importIndex, byGroup);
    });
    const buildGroup = (source: CatalogGroup, importIndex: number): CatalogGroup => {
      const nested = (source.groups ?? [])
        .filter((group) => appearing[importIndex].has(group))
        .map((group) => buildGroup(group, importIndex));
      const controls = (rootsByGroup.get(importIndex)?.get(source) ?? []).map(copyForestNode);
      const output = copyGroup(source, nested, controls);
      const params: Parameter[] = [];
      for (const param of source.params ?? []) params.push(placeParam(poolByImport, importIndex, param));
      if (params.length > 0) output.params = params;
      return output;
    };
    const groups: CatalogGroup[] = [];
    const controls: Control[] = [];
    imports.forEach((imported, importIndex) => {
      const top = (imported.catalog.groups ?? []).filter((group) => appearing[importIndex].has(group));
      for (const group of top) {
        groups.push(buildGroup(group, importIndex));
      }
      for (const root of forests[importIndex].roots) {
        if (ancestorGroup(imported, forests[importIndex].controlSet, root.source) === undefined) {
          controls.push(copyForestNode(root));
        }
      }
    });
    if (controls.length > 0) result.controls = controls;
    if (groups.length > 0) result.groups = groups;
  } else {
    // No merge, `as-is` false, or `flat`: the roots of the forest are the top-level controls (D8).
    const controls = roots.map(copyForestNode);
    if (controls.length > 0) result.controls = controls;
  }

  const loose = pool.filter((entry) => !entry.placed).map((entry) => copy(entry.source));
  if (loose.length > 0) result.params = loose;
  return { body: result, customParams };
}

/** Builds the controls of one `insert-controls` at a custom location (D8.1). */
function insertInto(insert: InsertControls, roots: readonly ForestNode[]): Control[] {
  const { index, nodes } = forestIndex(roots);
  const record = insert as unknown as Record<string, unknown>;
  const selected = selectControls(
    index,
    {
      all: isPlainObject(record["include-all"]),
      selectors: Array.isArray(record["include-controls"])
        ? (record["include-controls"].filter(isPlainObject) as never[])
        : [],
    },
    Array.isArray(record["exclude-controls"])
      ? (record["exclude-controls"].filter(isPlainObject) as never[])
      : [],
  );
  const selectedNodes = new Set<ForestNode>();
  for (const key of selected) {
    const node = nodes.get(key);
    if (node !== undefined) selectedNodes.add(node);
  }
  const children = new Map<ForestNode, ForestNode[]>();
  const top: ForestNode[] = [];
  // The index controls are the depth-first forest order.
  for (const key of index.controls) {
    const node = nodes.get(key)!;
    if (!selectedNodes.has(node)) continue;
    let parent: Control | CatalogGroup | Catalog | undefined = index.parents.get(key);
    let parentNode: ForestNode | undefined;
    while (parent !== undefined) {
      const candidate = nodes.get(parent as Control);
      if (candidate === undefined) break;
      if (selectedNodes.has(candidate)) {
        parentNode = candidate;
        break;
      }
      parent = index.parents.get(candidate.key);
    }
    if (parentNode === undefined) top.push(node);
    else {
      const list = children.get(parentNode) ?? [];
      list.push(node);
      children.set(parentNode, list);
    }
  }
  const order = typeof record.order === "string" ? record.order : undefined;
  // PRR-033: the nested selected controls follow the same order as the top-level controls. The sort is stable, so
  // controls with an equal `id` keep their document order.
  const build = (node: ForestNode): Control =>
    copyControl(node.source, ordered((children.get(node) ?? []).map(build), order));
  return ordered(top.map(build), order);
}
