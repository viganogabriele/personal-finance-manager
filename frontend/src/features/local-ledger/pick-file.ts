import { getDocumentAsync } from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

export async function pickLocalTextFile(): Promise<{ name: string; text: string } | null> {
  const result = await getDocumentAsync({
    // File providers can label text documents as generic binary data.
    type: '*/*',
    copyToCacheDirectory: true,
    base64: false,
  });
  const asset = result.assets?.[0];
  if (!asset) {
    return null;
  }

  if (Platform.OS === 'web') {
    try {
      if (!asset.file) {
        throw new Error('The picker did not return a file');
      }
      return { name: asset.name, text: await asset.file.text() };
    } finally {
      URL.revokeObjectURL(asset.uri);
    }
  }

  const copy = new File(asset.uri);
  try {
    return { name: asset.name, text: await copy.text() };
  } finally {
    if (copy.exists) {
      copy.delete();
    }
  }
}
