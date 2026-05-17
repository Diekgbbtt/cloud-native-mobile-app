# BUBBLE Brand Design System

## Overview
The Bubble app has been redesigned with a **bold and rounded** aesthetic. This document outlines the new design system, colors, typography, and component styling.

---

## 🎨 Color Palette

### Primary Brand Colors
- **Primary Purple**: `#9D4EDD` - Main brand color for actions and highlights
- **Accent Blue**: `#3A86FF` - Secondary accent color
- **Success Green**: `#06A77D` - Positive actions
- **Warning Orange**: `#FB5607` - Warnings and alerts
- **Danger Red**: `#D62828` - Destructive actions

### Neutral Colors
- **Background**: `#0A0E27` - Deep dark blue background
- **Surface**: `#16213E` - Dark blue surface for cards
- **Surface Light**: `#1E3A5F` - Lighter surface variations
- **Text**: `#FFFFFF` - Primary text (pure white)
- **Text Secondary**: `#B0B3C1` - Secondary/supporting text
- **Border**: `#3A3F54` - Prominent gray borders

---

## 🏐 Rounded Corners System

All components now use a consistent rounded corner scale:

| Size | Radius | Usage |
|------|--------|-------|
| Small | 12px | Small interactive elements |
| Medium | 20px | Buttons, badges, pills |
| Large | 28px | Cards, containers |
| XL | 36px | Large containers, tab indicators |
| Full | 999px | Completely rounded (circles) |

---

## 🔤 Typography System

### Font Weights
- **H1**: 900 (32px) - Major headings
- **H2**: 800 (28px) - Section titles
- **H3**: 800 (24px) - Card titles
- **H4**: 700 (20px) - Subheadings
- **Body**: 500 (16px) - Regular content
- **Caption**: 600 (14px) - Small text, labels

### Letter Spacing
- Headers: 0.5px to 2.5px for brand personality
- Body text: 0px to 1px

---

## 🎭 Component Styling

### Cards
- **Border Width**: 2px (bold)
- **Border Color**: Border gray (`#3A3F54`)
- **Border Radius**: 28px (large, soft)
- **Padding**: 20-24px
- **Shadow**: Medium drop shadow for depth
- **Background**: Surface color

### Buttons
- **Border Width**: 2px
- **Border Radius**: 20px (medium) to 36px (XL)
- **Padding**: 16-18px vertical, 20-48px horizontal
- **Font Weight**: 800 (bold)
- **Letter Spacing**: 0.5-1px

### Inputs
- **Border Width**: 2px
- **Border Color**: Border gray
- **Border Radius**: 20px (medium)
- **Padding**: 16px
- **Height**: 60-64px
- **Background**: Blue surface color

### Pills/Tags
- **Border Radius**: 20px
- **Border Width**: 1-2px
- **Padding**: 8-14px vertical, 12-24px horizontal

### Tabs
- **Border Radius**: 36px (XL) for active states
- **Border Width**: 2px
- **Padding**: 12px vertical, 24px horizontal
- **Font Weight**: 800

---

## 🔆 Shadows

The design system includes three shadow levels:

### Small Shadow
- Offset: 0px, 2px
- Opacity: 0.3
- Radius: 4px
- Usage: Subtle UI elements

### Medium Shadow
- Offset: 0px, 4px
- Opacity: 0.4
- Radius: 8px
- Usage: Cards, main containers

### Large Shadow
- Offset: 0px, 8px
- Opacity: 0.5
- Radius: 12px
- Usage: Floating buttons, modals

---

## 📱 Screen Guidelines

### Navigation Bar
- **Tab Radius**: 36px (pill-shaped)
- **Tab Border**: 2px solid
- **Active State**: Purple background + shadow
- **Inactive State**: Surface background + border
- **Bottom Border**: 2px divider

### Cards
- **Radius**: 28px
- **Border**: 2px solid border color
- **Padding**: 20px minimum
- **Shadow**: Medium shadow

### Buttons
- **CTA Buttons**: Purple background, 2px border, 28px radius
- **Secondary Buttons**: Surface background, border gray border
- **Danger Buttons**: Danger red border, transparent background

### Inputs
- **Field Height**: 60-64px
- **Radius**: 20px
- **Border**: 2px solid border color
- **Padding**: 16-20px

---

## ✨ Key Design Principles

1. **Bold**: Use strong borders (2px minimum), darker colors, confident typography
2. **Rounded**: Every interactive element has generous border radius
3. **Depth**: Consistent use of shadows and layering
4. **Accessible**: High contrast between text and backgrounds
5. **Consistent**: Reuse the design system values across all screens

---

## 📝 Implementation Notes

All screens have been updated to use the centralized `BubbleColors` and `DesignSystem` exports from `constants/theme.ts`. This ensures consistency across the app and makes future updates easy.

### Import Statement
```typescript
import { BubbleColors, DesignSystem } from '@/constants/theme';
```

### Updated Files
- ✅ `app/_layout.tsx` - Root layout with brand loading screen
- ✅ `app/login.tsx` - Login screen with new button styling
- ✅ `app/signup.tsx` - Signup screen with form inputs
- ✅ `app/(tabs)/_layout.tsx` - Tab navigation with bold pills
- ✅ `app/(tabs)/index.tsx` - Personal feed with bold cards
- ✅ `app/(tabs)/Create.tsx` - Create post/event screen
- ✅ `app/(tabs)/Discover.tsx` - Discovery section with event cards
- ✅ `app/(tabs)/Feed.tsx` - Main feed with posts
- ✅ `app/(tabs)/profile.tsx` - User profile screen

---

## 🎯 Future Enhancements

- Add animated transitions for interactive elements
- Implement haptic feedback on button presses
- Add gradient overlays for text on images
- Implement dark/light mode toggle (currently dark only)

