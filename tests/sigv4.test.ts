import { describe, expect, it } from 'vitest';
import { awsScope, parseAwsCredentials, signAwsV4 } from '../src/lib/sigv4';

describe('AWS Signature V4', () => {
  // The worked example from the AWS documentation ("Signing AWS requests with Signature Version 4").
  it('reproduces the documented example signature', async () => {
    const headers = await signAwsV4(
      { method: 'GET', url: 'https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' } },
      { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY' },
      { region: 'us-east-1', service: 'iam' },
      new Date('2015-08-30T12:36:00Z'),
    );
    expect(headers['X-Amz-Date']).toBe('20150830T123600Z');
    expect(headers.Authorization).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/iam/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7',
    );
  });

  it('signs the body and the session token, and changes with either', async () => {
    const sign = (body: string, sessionToken?: string) =>
      signAwsV4({ method: 'POST', url: 'https://abc.execute-api.eu-west-1.amazonaws.com/prod/orders?b=2&a=1 x', headers: {}, body }, { accessKeyId: 'AK', secretAccessKey: 'SK', sessionToken }, { region: 'eu-west-1', service: 'execute-api' }, new Date('2026-01-02T03:04:05Z'));
    const a = await sign('{"n":1}');
    const b = await sign('{"n":2}');
    const c = await sign('{"n":1}', 'TOKEN');
    expect(a.Authorization).toMatch(/Credential=AK\/20260102\/eu-west-1\/execute-api\/aws4_request, SignedHeaders=host;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(a.Authorization).not.toBe(b.Authorization);
    expect(c['X-Amz-Security-Token']).toBe('TOKEN');
    expect(c.Authorization).toContain('SignedHeaders=host;x-amz-date;x-amz-security-token');
    expect(await sign('{"n":1}')).toEqual(a); // deterministic
  });

  it('reads credentials and the signing scope', () => {
    expect(parseAwsCredentials('AKIA:secret')).toEqual({ accessKeyId: 'AKIA', secretAccessKey: 'secret', sessionToken: undefined });
    expect(parseAwsCredentials(' AKIA:sec:tok:en ')).toEqual({ accessKeyId: 'AKIA', secretAccessKey: 'sec', sessionToken: 'tok:en' });
    expect(parseAwsCredentials('just-one-part')).toBeNull();
    expect(awsScope('abc123.execute-api.ap-southeast-1.amazonaws.com')).toEqual({ service: 'execute-api', region: 'ap-southeast-1' });
    expect(awsScope('iam.amazonaws.com')).toEqual({ service: 'iam', region: 'us-east-1' });
    expect(awsScope('api.example.com')).toBeNull();
  });
});
