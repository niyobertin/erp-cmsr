// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { VsdcHealthDto } from '@cmsr/shared';
import { OfflineBanner } from './OfflineBanner.js';

const health = (overrides: Partial<VsdcHealthDto> = {}): VsdcHealthDto => ({
  deviceId: 'd1', branchId: 'b1', status: 'OK', lastOkAt: null, failures: 0, since: null, checkedAt: null,
  lastRraContactAt: null, hoursSinceRraContact: 3, offlineWarning: false, hoursUntilBlock: null, salesBlockedReason: null, ...overrides,
});
afterEach(cleanup);

describe('24-hour offline banner (CMSR-33)', () => {
  it('shows nothing while RRA was reached recently, or before the status is known', () => {
    const { container, rerender } = render(<OfflineBanner health={health()} />);
    expect(container.textContent).toBe('');
    rerender(<OfflineBanner health={null} />);
    expect(container.textContent).toBe('');
  });

  it('warns from 20 h with the time left before the block', () => {
    render(<OfflineBanner health={health({ offlineWarning: true, hoursSinceRraContact: 21.5, hoursUntilBlock: 2.5 })} />);
    const banner = screen.getByTestId('offline-warning-banner');
    expect(banner.textContent).toContain('No connection to RRA for 21 h');
    expect(banner.textContent).toContain('Sales will be blocked in 2 h 30 min');
  });

  it('turns red and says sales are blocked once the 24-hour rule applies', () => {
    render(<OfflineBanner health={health({ offlineWarning: true, hoursSinceRraContact: 24.2, salesBlockedReason: 'RRA_OFFLINE_24H' })} />);
    expect(screen.getByTestId('offline-blocked-banner').textContent).toContain('Sales are blocked');
    expect(screen.queryByTestId('offline-warning-banner')).toBeNull();
  });
});
