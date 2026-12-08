/**
 * The panel of the graph.
 *
 * The panel stands in the right upper corner of the graph and holds the
 * filters, the groups, the way the graph is drawn and the forces that place
 * the nodes. The names and the ranges of the settings are the ones of
 * Obsidian: the two buttons in the corner close the panel and restore the
 * default settings.
 */

import { useState } from "react";

import type { GraphOptions } from "../graph/options.ts";
import { Icon } from "./Icon.tsx";

export interface GraphControlsProps {
  /** The settings of the graph. */
  options: GraphOptions;
  /** Whether the graph shows the whole vault or one note. */
  scope: "global" | "local";
  /** Whether the panel stands open. */
  open: boolean;
  /** The user opened or closed the panel. */
  onToggle(): void;
  /** The user changed a setting. */
  onChange(options: GraphOptions): void;
  /** The user asked for the default settings. */
  onReset(): void;
}

/** The sections of the panel. */
type Section = "filter" | "groups" | "display" | "forces";

/** One switch of the panel. */
function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange(value: boolean): void;
}) {
  return (
    <label className="graph-toggle">
      <span className="graph-toggle-label">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="graph-toggle-switch" aria-hidden="true" />
    </label>
  );
}

/** One slider of the panel. */
function Slider({
  label,
  value,
  min,
  max,
  step,
  digits = 2,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  digits?: number;
  onChange(value: number): void;
}) {
  return (
    <div className="graph-slider">
      <div className="graph-slider-label">{label}</div>
      <div className="graph-slider-control">
        <span className="graph-slider-value">{value.toFixed(digits)}</span>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
    </div>
  );
}

/** The panel of the graph. */
export function GraphControls({
  options,
  scope,
  open,
  onToggle,
  onChange,
  onReset,
}: GraphControlsProps) {
  const [sections, setSections] = useState<Record<Section, boolean>>({
    filter: false,
    groups: false,
    display: false,
    forces: false,
  });

  const toggleSection = (section: Section) =>
    setSections((current) => ({ ...current, [section]: !current[section] }));

  const patch = <K extends keyof GraphOptions>(
    key: K,
    value: Partial<GraphOptions[K]>,
  ) => onChange({ ...options, [key]: { ...options[key], ...value } });

  if (!open) {
    return (
      <div className="graph-controls is-closed">
        <button
          type="button"
          className="graph-controls-button mod-open"
          title="Настройки графа"
          onClick={onToggle}
        >
          <Icon name="settings" />
        </button>
      </div>
    );
  }

  return (
    <div className="graph-controls">
      <button
        type="button"
        className="graph-controls-button mod-reset"
        title="Восстановить настройки по умолчанию"
        onClick={onReset}
      >
        <Icon name="restore" />
      </button>
      <button
        type="button"
        className="graph-controls-button mod-close"
        title="Закрыть"
        onClick={onToggle}
      >
        <Icon name="close" />
      </button>

      <div className="graph-controls-body">
        <section className="graph-section">
          <button
            type="button"
            className="graph-section-head"
            onClick={() => toggleSection("filter")}
          >
            <span className="graph-section-chevron">{sections.filter ? "▾" : "▸"}</span>
            Фильтры
          </button>

          {sections.filter && (
            <div className="graph-section-body">
              {scope === "global" ? (
                <>
                  <div className="graph-search-wrap">
                    <Icon name="search" />
                    <input
                      className="graph-search"
                      type="text"
                      value={options.filter.search}
                      placeholder="Искать в..."
                      onChange={(event) =>
                        patch("filter", { search: event.target.value })
                      }
                    />
                  </div>
                  <Toggle
                    label="Теги"
                    checked={options.filter.showTags}
                    onChange={(value) => patch("filter", { showTags: value })}
                  />
                  <Toggle
                    label="Вложения"
                    checked={options.filter.showAttachments}
                    onChange={(value) => patch("filter", { showAttachments: value })}
                  />
                  <Toggle
                    label="Только созданные заметки"
                    checked={options.filter.hideUnresolved}
                    onChange={(value) => patch("filter", { hideUnresolved: value })}
                  />
                  <Toggle
                    label="Объекты без связей"
                    checked={options.filter.showOrphans}
                    onChange={(value) => patch("filter", { showOrphans: value })}
                  />
                </>
              ) : (
                <>
                  <Slider
                    label="Глубина"
                    value={options.local.depth}
                    min={1}
                    max={5}
                    step={1}
                    digits={0}
                    onChange={(value) => patch("local", { depth: value })}
                  />
                  <Toggle
                    label="Входящие связи"
                    checked={options.local.backlinks}
                    onChange={(value) => patch("local", { backlinks: value })}
                  />
                  <Toggle
                    label="Исходящие связи"
                    checked={options.local.forelinks}
                    onChange={(value) => patch("local", { forelinks: value })}
                  />
                  <Toggle
                    label="Связи с соседними заметками"
                    checked={options.local.interlinks}
                    onChange={(value) => patch("local", { interlinks: value })}
                  />
                  <Toggle
                    label="Теги"
                    checked={options.filter.showTags}
                    onChange={(value) => patch("filter", { showTags: value })}
                  />
                  <Toggle
                    label="Вложения"
                    checked={options.filter.showAttachments}
                    onChange={(value) => patch("filter", { showAttachments: value })}
                  />
                  <Toggle
                    label="Только созданные заметки"
                    checked={options.filter.hideUnresolved}
                    onChange={(value) => patch("filter", { hideUnresolved: value })}
                  />
                </>
              )}
            </div>
          )}
        </section>

        <section className="graph-section">
          <button
            type="button"
            className="graph-section-head"
            onClick={() => toggleSection("groups")}
          >
            <span className="graph-section-chevron">{sections.groups ? "▾" : "▸"}</span>
            Группировка
          </button>

          {sections.groups && (
            <div className="graph-section-body">
              {options.groups.map((group, index) => (
                <div className="graph-group" key={`${group.query}-${index}`}>
                  <input
                    className="graph-group-query"
                    type="text"
                    value={group.query}
                    placeholder="Поисковый запрос..."
                    onChange={(event) => {
                      const groups = [...options.groups];
                      groups[index] = { ...group, query: event.target.value };
                      onChange({ ...options, groups });
                    }}
                  />
                  <input
                    className="graph-group-color"
                    type="color"
                    value={group.color}
                    title="Цвет группы"
                    onChange={(event) => {
                      const groups = [...options.groups];
                      groups[index] = { ...group, color: event.target.value };
                      onChange({ ...options, groups });
                    }}
                  />
                  <button
                    type="button"
                    className="graph-group-remove"
                    title="Удалить группу"
                    onClick={() =>
                      onChange({
                        ...options,
                        groups: options.groups.filter((_, i) => i !== index),
                      })
                    }
                  >
                    <Icon name="close" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="graph-group-add"
                onClick={() =>
                  onChange({
                    ...options,
                    groups: [...options.groups, { query: "", color: "#8a93a3" }],
                  })
                }
              >
                Новая группа
              </button>
            </div>
          )}
        </section>

        <section className="graph-section">
          <button
            type="button"
            className="graph-section-head"
            onClick={() => toggleSection("display")}
          >
            <span className="graph-section-chevron">{sections.display ? "▾" : "▸"}</span>
            Отображение
          </button>

          {sections.display && (
            <div className="graph-section-body">
              <Toggle
                label="Направление связей"
                checked={options.display.showArrow}
                onChange={(value) => patch("display", { showArrow: value })}
              />
              <Slider
                label="Порог исчезания текста"
                value={options.display.textFadeMultiplier}
                min={-3}
                max={3}
                step={0.1}
                onChange={(value) => patch("display", { textFadeMultiplier: value })}
              />
              <Slider
                label="Размер узла"
                value={options.display.nodeSizeMultiplier}
                min={0.1}
                max={5}
                step={0.1}
                onChange={(value) => patch("display", { nodeSizeMultiplier: value })}
              />
              <Slider
                label="Толщина линий"
                value={options.display.lineSizeMultiplier}
                min={0.1}
                max={5}
                step={0.1}
                onChange={(value) => patch("display", { lineSizeMultiplier: value })}
              />
            </div>
          )}
        </section>

        <section className="graph-section">
          <button
            type="button"
            className="graph-section-head"
            onClick={() => toggleSection("forces")}
          >
            <span className="graph-section-chevron">{sections.forces ? "▾" : "▸"}</span>
            Силы
          </button>

          {sections.forces && (
            <div className="graph-section-body">
              <Slider
                label="Сила притяжения"
                value={options.forces.centerStrength}
                min={0}
                max={1}
                step={0.01}
                onChange={(value) => patch("forces", { centerStrength: value })}
              />
              <Slider
                label="Сила отталкивания"
                value={options.forces.repelStrength}
                min={0}
                max={20}
                step={0.1}
                onChange={(value) => patch("forces", { repelStrength: value })}
              />
              <Slider
                label="Сила связи"
                value={options.forces.linkStrength}
                min={0}
                max={1}
                step={0.01}
                onChange={(value) => patch("forces", { linkStrength: value })}
              />
              <Slider
                label="Расстояние между узлами"
                value={options.forces.linkDistance}
                min={30}
                max={500}
                step={1}
                digits={0}
                onChange={(value) => patch("forces", { linkDistance: value })}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
