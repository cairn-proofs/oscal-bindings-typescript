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
 * Control selection for one import and for `insert-controls` (D7 of implement-profile-resolution).
 */
import type { Catalog, CatalogGroup, Control, ControlCommonSelectControlById } from "./generated/oscal.ts";
import { globMatches } from "./profile-model.ts";

/** The index of the controls of one imported catalog. */
export interface ControlIndex {
  /** Each control id maps to each control with that id, in document order. */
  readonly byId: ReadonlyMap<string, readonly Control[]>;
  /** Each control in document order. */
  readonly controls: readonly Control[];
  /** The descendant controls of a control, in document order. */
  descendants(control: Control): readonly Control[];
  /** The parent of each control. The parent of a top-level control is the catalog. */
  readonly parents: ReadonlyMap<Control, Control | CatalogGroup | Catalog>;
  /** The parent of each control and group. The parent of a top-level item is the catalog. */
  readonly allParents: ReadonlyMap<Control | CatalogGroup, Control | CatalogGroup | Catalog>;
}

/** Builds the index of `catalog` with one depth-first walk in model order. */
export function buildControlIndex(catalog: Catalog): ControlIndex {
  const byId = new Map<string, Control[]>();
  const controls: Control[] = [];
  const parents = new Map<Control, Control | CatalogGroup | Catalog>();
  const allParents = new Map<Control | CatalogGroup, Control | CatalogGroup | Catalog>();
  const descendantMap = new Map<Control, Control[]>();

  const visitControl = (control: Control, parent: Control | CatalogGroup | Catalog): Control[] => {
    controls.push(control);
    parents.set(control, parent);
    allParents.set(control, parent);
    if (typeof control.id === "string") {
      const found = byId.get(control.id) ?? [];
      found.push(control);
      byId.set(control.id, found);
    }
    const descendants: Control[] = [];
    for (const child of control.controls ?? []) {
      descendants.push(...visitControl(child, control));
    }
    descendantMap.set(control, descendants);
    return [control, ...descendants];
  };
  const visitGroup = (group: CatalogGroup, parent: Control | CatalogGroup | Catalog): void => {
    allParents.set(group, parent);
    for (const nested of group.groups ?? []) visitGroup(nested, group);
    for (const child of group.controls ?? []) visitControl(child, group);
  };

  for (const control of catalog.controls ?? []) visitControl(control, catalog);
  for (const group of catalog.groups ?? []) visitGroup(group, catalog);

  return {
    byId,
    controls,
    parents,
    allParents,
    descendants: (control) => descendantMap.get(control) ?? [],
  };
}

/** The controls that one `with-ids` or `matching` selector selects. */
function selectedBy(index: ControlIndex, selector: ControlCommonSelectControlById): Set<Control> {
  const selected = new Set<Control>();
  // A member with the wrong JSON type counts as absent (D15), as in the other selection code.
  const withIds: unknown = selector["with-ids"];
  for (const id of Array.isArray(withIds) ? withIds : []) {
    if (typeof id !== "string") continue;
    for (const control of index.byId.get(id) ?? []) selected.add(control);
  }
  const matchings: unknown = selector.matching;
  for (const matching of Array.isArray(matchings) ? matchings : []) {
    if (matching === null || typeof matching !== "object" || typeof matching.pattern !== "string") continue;
    for (const control of index.controls) {
      if (globMatches(matching.pattern, control.id)) selected.add(control);
    }
  }
  if (selector["with-child-controls"] === "yes") {
    for (const control of [...selected]) {
      for (const descendant of index.descendants(control)) selected.add(descendant);
    }
  }
  return selected;
}

/**
 * The controls of a selection, by identity (PRR-005 to PRR-010). The include entries add their selections, and the
 * exclude entries remove theirs. `with-child-controls` applies to each entry.
 */
export function selectControls(
  index: ControlIndex,
  include: { all: boolean; selectors: readonly ControlCommonSelectControlById[] },
  exclude: readonly ControlCommonSelectControlById[],
): Set<Control> {
  const included = new Set<Control>();
  if (include.all) {
    for (const control of index.controls) included.add(control);
  }
  for (const selector of include.selectors) {
    for (const control of selectedBy(index, selector)) included.add(control);
  }
  const excluded = selectExcluded(index, exclude);
  for (const control of excluded) included.delete(control);
  return included;
}

/** The controls that the exclude entries select, with their descendants when an entry says so (PRR-009, PRR-010). */
export function selectExcluded(
  index: ControlIndex,
  exclude: readonly ControlCommonSelectControlById[],
): Set<Control> {
  const excluded = new Set<Control>();
  for (const selector of exclude) {
    for (const control of selectedBy(index, selector)) excluded.add(control);
  }
  return excluded;
}

/**
 * Adds each ancestor control of each selected control, unless the excluded set holds that ancestor (PRR-010.03). An
 * `insert-controls` does not call this function (PRR-016).
 */
export function withAncestors(
  selected: ReadonlySet<Control>,
  excluded: ReadonlySet<Control>,
  parents: ReadonlyMap<Control, Control | CatalogGroup | Catalog>,
): Set<Control> {
  const result = new Set(selected);
  for (const control of selected) {
    let current: Control | CatalogGroup | Catalog | undefined = control;
    while (true) {
      const parent = parents.get(current as Control);
      if (parent === undefined || !parents.has(parent as Control)) break;
      current = parent;
      if (!excluded.has(current as Control)) result.add(current as Control);
    }
  }
  return result;
}
