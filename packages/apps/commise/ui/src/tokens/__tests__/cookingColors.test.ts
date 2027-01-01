/**
 * The cooking page's colour roles, value by value in both themes, typed from the approved build spec (section 5, D184).
 * Their contrast pairs stand in `redesignContrast.test.ts`.
 *
 * Mutation lens: change any one value, swap a light and a dark value, or point `onRinging` at the theme's ink, and the
 * row naming it fails.
 */
import { describe, expect, it } from 'vitest';

import { role, roleDark, type Role } from '../colors.js';

const VALUES: readonly (readonly [Role, string, string])[] = [
    ['paperCalm', '#EEF4F9', '#0E161E'],
    ['inkSoft', '#3C4A57', '#C3CBD3'],
    ['actionSoft', '#D3E3F0', '#33506A'],
    ['onActionSoft', '#1C3D58', '#CFE1F0'],
    ['chipFill', '#E6EFF6', '#2A3642'],
    ['lineRule', '#A9BFD1', '#44525F'],
    ['ringing', '#FBD080', '#EFBA64'],
    ['onRinging', '#171B20', '#171B20'],
    ['onRingingFill', '#FFFFFF', '#FFFFFF'],
    ['ringingButton', 'rgba(255, 255, 255, 0.7)', 'rgba(255, 255, 255, 0.7)'],
    ['readingGround', '#FFFFFF', '#172029'],
    ['backFill', '#FFFFFF', '#33404D'],
    ['progressFill', '#264A68', '#96BCDE'],
    ['progressTrack', 'rgba(38, 74, 104, 0.18)', 'rgba(150, 188, 222, 0.22)'],
];

describe('the cooking page colour roles', () => {
    it.each(VALUES)('%s is %s in light and %s in dark', (name, light, dark) => {
        expect(role[name].toUpperCase()).toBe(light.toUpperCase());
        expect(roleDark[name].toUpperCase()).toBe(dark.toUpperCase());
    });
});
