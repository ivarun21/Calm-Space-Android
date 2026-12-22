import { screenLabel } from '../lib/screenActivity';
import { activityLabel } from '../lib/integrity';

describe('screen activity logging', () => {
  it('names main screens for the activity log', () => {
    expect(screenLabel('/student/toolkit')).toBe('Toolkit');
    expect(screenLabel('/student/settings')).toBe('Settings');
    expect(screenLabel('/expert/schedule')).toBe('Schedule Calendar');
    expect(screenLabel('/student/mood-history')).toBe('Mood Calendar');
    expect(screenLabel('/student/toolkit-breathing')).toBe('Breathing');
  });

  it('has plain labels for the new actions', () => {
    expect(activityLabel('screen.open')).toBe('Opened');
    expect(activityLabel('breathing.select')).toBe('Breathing selected');
    expect(activityLabel('settings.update')).toBe('Settings updated');
    expect(activityLabel('calendar.update')).toBe('Calendar updated');
  });
});
