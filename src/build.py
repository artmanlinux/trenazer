css=open('src/app.css').read(); body=open('src/body.html').read()
import subprocess, datetime
try:
    n=int(subprocess.run(['git','rev-list','--count','HEAD'],capture_output=True,text=True).stdout.strip())+1
except Exception:
    n=0
import os
n=int(os.environ.get('VERSION_N', n))
ver='1.%d · %s' % (n, datetime.date.today().strftime('%-d. %-m. %Y'))
app=open('src/app.js').read()
mk='/* ---------------- init ---------------- */'
assert mk in app
app=app.replace(mk, open('src/stats.js').read()+'\n'+open('src/video.js').read()+'\n'+open('src/nas.js').read()+'\n'+open('src/food.js').read()+'\n'+open('src/nutrition.js').read()+'\n'+open('src/health.js').read()+'\n'+open('src/hrmode.js').read()+'\n'+open('src/ownfood.js').read()+'\n'+mk)
js='\n'.join([open('src/fit.js').read(), open('src/route.js').read(), app]).replace('__VERSION__',ver)
html=f'''<!DOCTYPE html>
<html lang="sl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Trenažer – virtualne poti</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
{css}
</style>
</head>
<body>
{body}
<script>
{js}
</script>
</body>
</html>
'''
open('trenazer.html','w').write(html)
print(len(html))
