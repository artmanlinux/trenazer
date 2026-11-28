css=open('src/app.css').read(); body=open('src/body.html').read()
js='\n'.join(open('src/'+f).read() for f in ['fit.js','route.js','app.js'])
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
