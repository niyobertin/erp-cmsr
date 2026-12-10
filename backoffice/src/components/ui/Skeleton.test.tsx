// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Skeleton, SkeletonTableRows } from './Skeleton.js';

afterEach(cleanup);

describe('shared skeletons', () => {
  it('hides decorative blocks from assistive technology and disables animation for reduced motion', () => {
    const { container } = render(<Skeleton className="h-4 w-20" />);
    const skeleton = container.querySelector('span');

    expect(skeleton?.getAttribute('aria-hidden')).toBe('true');
    expect(skeleton?.className).toContain('motion-reduce:animate-none');
  });

  it('renders the requested number of rows with a cell for each column', () => {
    const { container } = render(
      <table>
        <SkeletonTableRows columns={['w-12', 'w-24', 'w-16']} rows={4} />
      </table>,
    );

    expect(container.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(container.querySelectorAll('tbody td')).toHaveLength(12);
  });
});
