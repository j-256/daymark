---
name: "Daymark"
description: "A pocket checklist for everyday routines."
colors:
  green: "#246b47"
  pale: "#e2f0e3"
  paper: "#f8faf7"
  surface: "#fff"
  ink: "#203027"
  muted: "#627267"
  line: "#dce5db"
  subtle: "#eef2eb"
  amber: "#795715"
  warning: "#fff1ce"
  danger: "#a33029"
  green-dark: "#a7d9b3"
  pale-dark: "#263e2d"
  paper-dark: "#151c18"
  surface-dark: "#1b251e"
  ink-dark: "#e3ebe1"
  muted-dark: "#a7b5a8"
  line-dark: "#344137"
  subtle-dark: "#263128"
  amber-dark: "#e6c77f"
  warning-dark: "#3d331c"
  danger-dark: "#ffaca5"
  on-primary-dark: "#173321"
typography:
  headline:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "21px"
    fontWeight: 650
    lineHeight: 1.4
    letterSpacing: "-0.5px"
  title:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.4
  item-name:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "14px"
    fontWeight: 550
    lineHeight: 1.4
  section-label:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "10px"
    fontWeight: 650
    lineHeight: 1.4
    letterSpacing: "0.8px"
  workspace-label:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.4
  metadata:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
  supporting-text:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
  subheading:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.4
  field-entry:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "16px"
    lineHeight: 1.4
  dialog-title:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "19px"
    fontWeight: 600
    lineHeight: 1.4
  pattern-total:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "23px"
    fontWeight: 700
    lineHeight: 1
rounded:
  field: "6px"
  button: "7px"
  control: "8px"
  menu: "10px"
  card: "12px"
  frame: "14px"
  sheet-top: "16px"
spacing:
  tight: "4px"
  related: "8px"
  gutter: "12px"
  sheet: "16px"
  wide-gutter: "24px"
components:
  button-primary:
    backgroundColor: "{colors.green}"
    textColor: "{colors.surface}"
    rounded: "{rounded.button}"
    padding: "10px 14px"
  button-secondary:
    backgroundColor: "{colors.subtle}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    padding: "10px 14px"
  text-button:
    textColor: "{colors.green}"
    padding: "0 6px"
  text-field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "9px 10px"
  workspace-chip:
    textColor: "{colors.green}"
    padding: "0 6px"
  tabs:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
  stock-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "12px"
  status-button:
    width: "48px"
    height: "48px"
    rounded: "{rounded.button}"
---

# Daymark design system

## Overview

**Creative North Star: "The Pocket Checklist"**

Daymark is quiet and matter-of-fact. A person checking a routine can read the item name on the left and find its mark on the right. A date, a slot name, or a short label supplies the context needed to interpret that mark.

**Key characteristics**

- One row per item or slot, with a consistent place to look for its state.
- A compact visible mark inside a larger tap target.
- The same symbols in Today, Weeks, and Journal.

## Colors

**Check green** identifies confirmations, available actions, and the active destination. A confirmed check sits on a pale green square. The selected tab uses the same pairing across its full width. In Weeks, today has a tinted heading and the selected day has an underline. These cues can appear together.

**Paper** fills the scrolling workspace. The header, bottom tabs, inventory cards, and dialogs use the surface color. Ink carries names and headings. Muted text carries dates, slot details, and captions. Fine dividing lines separate rows.

**Attention amber** identifies a conflict, a low supply, or a recovery notice. Danger identifies errors and permanent deletion. Use it for the Delete label in a selection and for the final confirmation button with contrasting surface text. The dark theme retains these roles and uses lighter foregrounds on dark surfaces. Dark primary buttons use the on-primary-dark ink on the lighter check green. The live panel's tonal strips illustrate the hues. The named swatches are the colors used by the app.

**The Status Mark Rule.** Give each recorded state its own symbol. Use color to reinforce the distinction. Unknown is an open circle, confirmed a check, skipped a minus, and conflict a warning triangle.

## Typography

Use the system sans-serif throughout. A screen opens with a compact heading. Within a row, the item name has slightly more weight than the slot or time beneath it. Category labels are small, uppercase, and letter-spaced. Reserve that treatment for grouping. Dates, tab labels, and the Weeks legend use the 12px metadata size in ordinary case. Explanatory hints use the 14px body size so instructions are easy to read alongside the controls.

## Layout

A top bar and a bottom row of labeled tabs frame the scrolling view. The installed app uses the small viewport height so both bars stay visible after a refresh. In a browser tab the frame follows the dynamic viewport height as browser controls move.

Today keeps the name and status on one line, with details wrapping beneath the name. Schedule labels explain which marks count toward progress. A tracker with extra occurrences has one text action below its last slot, with the count and latest known time. Weeks gives each day an equal column and keeps the day headings visible while scrolling. On a narrow screen the tracker label sits above its week. On a wide screen the label has its own 280px column to the left.

Journal puts search and the calendar above dated entries on narrow screens and beside them on wide screens. A dot under a calendar date represents a matching entry, with three dots for three or more. Today has a pale green background. An underline identifies the selected date. Each entry displays its own status mark beside a separate Edit or Review action.

Automatic layout changes at 600px and 900px. At the first breakpoint, content gains wider gutters and the app sits in a bordered frame. At the second, weekly labels move alongside the grid. The frame tops out at 1080px and the Today list at 700px on medium and wide layouts. An explicit Compact preference caps the app at 390px. An explicit Wide preference keeps a 900px minimum for the content and lets it scroll inside the frame.

## Elevation & Depth

Today and Weeks rows sit flat on the page with fine dividing lines. Open the gear menu over Weeks. Its opaque surface covers part of the calendar, and a soft shadow follows the menu edge. The desktop frame, dialog sheet, and Undo message each cast a shadow. The dialog also dims the page behind it. The narrow green line under a selected date is a selection indicator.

## Shapes

Controls have small corner radii. A Today mark is a 32px rounded square centered in a 48px button. A weekly mark is 29px inside a cell at least 44px wide and 44px tall. Inventory cards have roomier corners. On compact layouts, sheets meet the bottom edge with 16px top corners. Medium and wide layouts center the sheet and round all four corners.

## Components

- **Tracker row.** The name opens details. The separate status control records the occurrence. A note marker or extra count can sit beneath a weekly mark.
- **Tracker management.** Keep the tracker name, reminder bell, history, Archive or Restore, and trash action separate. Show the bell on active trackers in signed-in workspaces and in Daymark Preview. Group each reminder with its own lock-screen preference in the sheet. During selection, replace row actions with a full-width checkbox label and a pale background for selected rows. Keep the selection controls visible while scrolling. Show the affected names and consequences in a sheet before permanent deletion.
- **Actions and fields.** Use the solid primary button for the form's commit action, the outlined secondary for supporting actions, and green text actions for details. Fields use a paper fill, a thin border, and 16px entry text. Keyboard focus uses a 2px green outline offset by 2px.
- **Workspace indicator.** A small icon and short label identify the workspace or sync state in the top bar. A spinning sync icon stops rotating when reduced motion is requested. The test build labels this control Preview and uses a blue calendar with a play symbol for its launcher icon.
- **Navigation.** Give each destination an equal share of the bottom bar. Stack its icon over the label. Keep the system's bottom safe area below the controls.
- **Inventory card.** Group the name, remaining quantity, and stock actions in one bordered surface. Keep a low-stock label or review action beside the name.
- **Undo.** Place the transient message just above the tabs. If an extra log changes while a sheet stays open, keep Undo inside that sheet so the action remains reachable. Use an ink background, contrasting text, and an underlined action aligned to the right.

## Do's and Don'ts

- Do align the tracker name, its slot, and its status so the relationship survives a long name.
- Do give the selected tab both a visible label and a tinted background.
- Do keep the keyboard focus outline visible around the control.
- Don't use an unchecked entry to imply a deliberate skip.
- Don't shrink the tap target to match the visible mark.
