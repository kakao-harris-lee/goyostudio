import { Card } from '@astryxdesign/core/Card';
import { Text } from '@astryxdesign/core/Text';
import { Fragment } from 'react';

export function MessageBox({ message }: { message: string }) {
  return (
    <Card padding={3}>
      <Text type="supporting" color="primary" display="block">
        {message.split('\n').map((line, i) => (
          <Fragment key={i}>
            {i > 0 && <br />}
            {line}
          </Fragment>
        ))}
      </Text>
    </Card>
  );
}
