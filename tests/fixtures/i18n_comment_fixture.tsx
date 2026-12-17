import React from 'react';

// Mock useLanguage hook
const t = (key: string, _params?: any) => key;

export const FixtureComponent: React.FC = () => {
  // Fake call in single-line comment 1:
  // t('fixture.fake_comment_single_1')

  const title = "Fixture Title"; // t('fixture.fake_comment_single_2')

  /* Fake call in block comment 1:
   * t('fixture.fake_comment_block_1')
   */

  /*
    t('fixture.fake_comment_block_2')
  */

  // ONLY 1 REAL VALID CALL IN AST:
  return (
    <div className="fixture-box">
      <h1>{t('fixture.real_key')}</h1>
      <p>{title}</p>
    </div>
  );
};
