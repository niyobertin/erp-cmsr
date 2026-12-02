// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { screen } from '@testing-library/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { Can, PermissionProvider } from './permissions.js';

afterEach(cleanup);

describe('<Can>', () => {
  it('shows children only when the user holds the permission', () => {
    render(
      <PermissionProvider permissions={['sales.create']}>
        <Can permission="sales.create"><span>sell</span></Can>
        <Can permission="sales.refund" fallback={<span>no refund</span>}>
          <span>refund</span>
        </Can>
        <Can permission={['stock.adjust', 'sales.create']}><span>either</span></Can>
      </PermissionProvider>,
    );
    expect(screen.queryByText('sell')).not.toBeNull();
    expect(screen.queryByText('refund')).toBeNull();
    expect(screen.queryByText('no refund')).not.toBeNull();
    expect(screen.queryByText('either')).not.toBeNull();
  });

  it('shows nothing without a provider', () => {
    render(<Can permission="audit.view"><span>audit</span></Can>);
    expect(screen.queryByText('audit')).toBeNull();
  });
});
