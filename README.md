More about me and my work at [dimitr.ie](https://dimitr.ie). Below: how to check files from me, and how to send me encrypted ones.

## My public key

Files I publish come with a signature: a small extra file that only I can make. With the key below, anyone can check that a file came from me and hasn't been changed.

```
U0zXgkwit6qWzRpypCFDobB7FYJGx3HBHlEk27BhyWImP2derIWHTF2f
```

[How to check that this key is mine →](VERIFY.md)

## Send me a file only I can open

[keys.txt](keys.txt), signed with the key above, also lists my encryption key. Encrypt the file with [age](https://age-encryption.org) 1.3 or newer, then send me FILE.age any way you like:

```sh
grep '^age1pq1' keys.txt > dimitrie.txt
age -R dimitrie.txt -o FILE.age FILE
```
